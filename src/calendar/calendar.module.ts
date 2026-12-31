import { Controller, Delete, Get, Injectable, Module, Param, Post, Put, BadRequestException } from '@nestjs/common'
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import { EventType, Recurrence } from '@prisma/client'
import { DateTime } from 'luxon'
import { z } from 'zod'
import { Current, Require, type Actor } from '../auth/session'
import { audit } from '../audit/audit'
import { Database } from '../common/database'
import { BodyDto, QueryDto, date, dateRange, found, id, notes, text, Validate, ZONE } from '../common/validation'
import { occurrences } from './occurrences'

const instant = z.iso.datetime({ offset: true }).transform((value) => new Date(value))
const form = z.strictObject({
  title: text(), description: notes, startAt: instant, endAt: instant, type: z.enum(EventType),
  shared: z.boolean().default(false), recurrence: z.enum(Recurrence).default('NONE'),
  repeatsUntil: date.nullable().default(null), participantIds: z.array(id).max(100).default([]).transform((ids) => [...new Set(ids)]),
}).refine((row) => +row.endAt > +row.startAt && +row.endAt - +row.startAt <= 7 * 86400000, 'El evento debe durar entre un minuto y siete días.')
  .refine((row) => row.recurrence === 'NONE' || (row.repeatsUntil !== null && row.repeatsUntil.toISOString().slice(0, 10) >=
    DateTime.fromJSDate(row.startAt, { zone: ZONE }).toISODate()!), 'Indica una fecha final de recurrencia válida.')
const relation = { participants: { select: { userId: true, user: { select: { name: true } } } } }

@Injectable()
class CalendarService {
  constructor(private readonly db: Database) {}

  async list(actor: Actor, range: z.output<typeof dateRange>) {
    const from = DateTime.fromISO(range.from.toISOString().slice(0, 10), { zone: ZONE })
    const until = DateTime.fromISO(range.to.toISOString().slice(0, 10), { zone: ZONE }).plus({ days: 1 })
    const [events, missions, deliverables] = await Promise.all([
      this.db.calendarEvent.findMany({
        where: { orgId: actor.orgId, startAt: { lt: until.toJSDate() }, AND: [
          { OR: [{ ownerId: actor.id }, { shared: true }, { participants: { some: { userId: actor.id } } }] },
          { OR: [{ endAt: { gt: from.toJSDate() } }, { recurrence: { not: 'NONE' }, repeatsUntil: { gte: new Date(from.minus({ days: 7 }).toISODate()!) } }] },
        ] }, include: relation,
      }),
      actor.permissions.includes('missions.read') ? this.db.mission.findMany({ where: {
        orgId: actor.orgId, assigneeId: actor.id, dueOn: { gte: range.from, lte: range.to },
      }, select: { id: true, title: true, dueOn: true, completedAt: true } }) : [],
      actor.permissions.includes('projects.read') ? this.db.deliverable.findMany({ where: {
        project: { orgId: actor.orgId, ...(actor.roleKey === 'MEMBER' ? { members: { some: { userId: actor.id } } } : {}) }, dueOn: { gte: range.from, lte: range.to },
      }, select: { id: true, title: true, dueOn: true, projectId: true, deliveredAt: true } }) : [],
    ])
    return { events: events.flatMap((event) => occurrences(event, from, until).map((item) => ({ ...item, seriesStartAt: event.startAt, seriesEndAt: event.endAt }))).sort((a, b) => +a.startAt - +b.startAt), missions, deliverables }
  }

  async save(actor: Actor, input: z.output<typeof form>, eventId?: string) {
    const { participantIds, ...body } = input
    return this.db.$transaction(async (db) => {
      const valid = await db.user.count({ where: { id: { in: participantIds }, orgId: actor.orgId, active: true } })
      if (valid !== participantIds.length) throw new BadRequestException('Hay participantes no disponibles.')
      const scope = { orgId: actor.orgId, ownerId: actor.id }
      const create = participantIds.map((userId) => ({ userId }))
      const row = eventId
        ? await db.calendarEvent.update({ where: { ...scope, id: eventId }, data: { ...body, participants: { deleteMany: {}, create } }, include: relation })
        : await db.calendarEvent.create({ data: { ...body, ...scope, participants: { create } }, include: relation })
      await audit(db, actor, 'event', row.id, eventId ? 'UPDATED' : 'CREATED', row.title)
      return row
    })
  }

  remove(actor: Actor, eventId: string) {
    return this.db.$transaction(async (db) => {
      const row = found(await db.calendarEvent.findFirst({ where: { id: eventId, orgId: actor.orgId, ownerId: actor.id } }))
      await db.calendarEvent.delete({ where: { id: row.id, orgId: actor.orgId } })
      await audit(db, actor, 'event', row.id, 'DELETED', row.title)
      return { removed: true }
    })
  }
}

@ApiTags('Calendario')
@ApiCookieAuth('m3_access')
@Controller('calendar')
class CalendarController {
  constructor(private readonly service: CalendarService) {}
  @Get() @Require('calendar.read')
  list(@Current() actor: Actor, @QueryDto(dateRange) range: z.output<typeof dateRange>) { return this.service.list(actor, range) }
  @Post('events') @Require('calendar.write')
  add(@Current() actor: Actor, @BodyDto(form) body: z.output<typeof form>) { return this.service.save(actor, body) }
  @Put('events/:id') @Require('calendar.write')
  edit(@Current() actor: Actor, @Param('id', new Validate(id)) eventId: string, @BodyDto(form) body: z.output<typeof form>) {
    return this.service.save(actor, body, eventId)
  }
  @Delete('events/:id') @Require('calendar.write')
  remove(@Current() actor: Actor, @Param('id', new Validate(id)) eventId: string) { return this.service.remove(actor, eventId) }
}

@Module({ controllers: [CalendarController], providers: [CalendarService] })
export class CalendarModule {}
