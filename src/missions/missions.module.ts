import { ConflictException, Controller, ForbiddenException, Get, Injectable, Module, Param, Patch, Post, Put } from '@nestjs/common'
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import { Priority, type Prisma } from '@prisma/client'
import { z } from 'zod'
import { Current, Require, type Actor } from '../auth/session'
import { audit } from '../audit/audit'
import { Database } from '../common/database'
import { BodyDto, QueryDto, date, found, id, notes, text, today, Validate } from '../common/validation'
import { snapshot } from '../innovation/scrum'

const form = z.strictObject({ title: text(), description: notes, dueOn: date, assigneeId: id, priority: z.enum(Priority).default('NORMAL') })
const list = z.strictObject({ from: date.optional(), to: date.optional(), assigneeId: id.optional(), status: z.enum(['OPEN', 'DONE']).optional() })
const completion = z.strictObject({ completed: z.boolean() })
const assignee = { select: { id: true, name: true } }

@Injectable()
class MissionsService {
  constructor(private readonly db: Database) {}

  private scope(actor: Actor, userId?: string): Prisma.MissionWhereInput {
    const canAssign = actor.permissions.includes('missions.assign')
    if (!canAssign && userId && userId !== actor.id) throw new ForbiddenException()
    return { orgId: actor.orgId, assigneeId: canAssign ? userId : actor.id }
  }

  list(actor: Actor, filter: z.output<typeof list>) {
    return this.db.mission.findMany({ where: { ...this.scope(actor, filter.assigneeId),
      dueOn: { gte: filter.from, lte: filter.to },
      ...(filter.status ? { completedAt: filter.status === 'OPEN' ? null : { not: null } } : {}),
    }, include: { assignee }, orderBy: [{ dueOn: 'asc' }, { createdAt: 'desc' }] })
  }

  async save(actor: Actor, body: z.output<typeof form>, missionId?: string) {
    this.scope(actor, body.assigneeId)
    return this.db.$transaction(async (db) => {
      found(await db.user.findFirst({ where: { id: body.assigneeId, orgId: actor.orgId, active: true }, select: { id: true } }))
      const old = missionId ? found(await db.mission.findFirst({ where: { ...this.scope(actor), id: missionId } })) : null
      if (old && await db.developmentTask.count({ where: { missionId: old.id } })) {
        throw new ConflictException('Edita la asignación y fecha desde la tarea de Proyectos Innovadores.')
      }
      const row = old
        ? await db.mission.update({ where: { id: old.id, orgId: actor.orgId }, data: body, include: { assignee } })
        : await db.mission.create({ data: { ...body, orgId: actor.orgId }, include: { assignee } })
      await audit(db, actor, 'mission', row.id, !old ? 'CREATED' : +old.dueOn !== +row.dueOn ? 'RESCHEDULED' : 'UPDATED', row.title,
        { dueOn: row.dueOn.toISOString(), assigneeId: row.assigneeId, ...(old ? { previousDueOn: old.dueOn.toISOString() } : {}) })
      if (row.assigneeId !== actor.id && old?.assigneeId !== row.assigneeId) {
        await db.notification.create({ data: { userId: row.assigneeId, text: `Nueva misión asignada: ${row.title}` } })
      }
      return row
    })
  }

  async complete(actor: Actor, missionId: string, completed: boolean) {
    return this.db.$transaction(async (db) => {
      const current = found(await db.mission.findFirst({ where: { ...this.scope(actor), id: missionId } }))
      if (Boolean(current.completedAt) === completed) return current
      const completedAt = completed ? new Date() : null
      const task = await db.developmentTask.findFirst({ where: { missionId, product: { orgId: actor.orgId } }, include: { sprint: { select: { status: true } } } })
      if (task) {
        if (task.sprint?.status === 'CLOSED') throw new ConflictException('La tarea pertenece a un sprint cerrado.')
        const column = found(await db.productColumn.findFirst({ where: { productId: task.productId, terminal: completed }, orderBy: { position: 'asc' } }))
        await db.developmentTask.update({ where: { id: task.id }, data: { columnId: column.id, completedAt, progress: completed ? 100 : 0 } })
        await snapshot(db, task.sprintId)
        await audit(db, actor, 'development-task', task.id, completed ? 'COMPLETED' : 'REOPENED', task.title, { productId: task.productId, source: 'mission' })
      }
      const row = await db.mission.update({ where: { id: missionId, orgId: actor.orgId }, data: { completedAt } })
      await audit(db, actor, 'mission', row.id, completed ? 'COMPLETED' : 'REOPENED', row.title)
      return row
    })
  }

  async history(actor: Actor, missionId: string) {
    found(await this.db.mission.findFirst({ where: { ...this.scope(actor), id: missionId } }))
    return this.db.auditLog.findMany({ where: { orgId: actor.orgId, entity: 'mission', recordId: missionId },
      include: { actor: assignee }, orderBy: { createdAt: 'desc' } })
  }
}

@ApiTags('Misiones')
@ApiCookieAuth('m3_access')
@Controller('missions')
class MissionsController {
  constructor(private readonly service: MissionsService) {}
  @Get() @Require('missions.read')
  list(@Current() actor: Actor, @QueryDto(list) filters: z.output<typeof list>) { return this.service.list(actor, filters) }
  @Get('today') @Require('missions.read')
  daily(@Current() actor: Actor) {
    const now = new Date(today())
    return this.service.list(actor, { assigneeId: actor.id, from: now, to: now })
  }
  @Get(':id/history') @Require('missions.read')
  history(@Current() actor: Actor, @Param('id', new Validate(id)) missionId: string) { return this.service.history(actor, missionId) }
  @Post() @Require('missions.write')
  add(@Current() actor: Actor, @BodyDto(form) body: z.output<typeof form>) { return this.service.save(actor, body) }
  @Put(':id') @Require('missions.write')
  update(@Current() actor: Actor, @Param('id', new Validate(id)) missionId: string, @BodyDto(form) body: z.output<typeof form>) {
    return this.service.save(actor, body, missionId)
  }
  @Patch(':id/completion') @Require('missions.write')
  complete(@Current() actor: Actor, @Param('id', new Validate(id)) missionId: string, @BodyDto(completion) body: z.output<typeof completion>) {
    return this.service.complete(actor, missionId, body.completed)
  }
}

@Module({ controllers: [MissionsController], providers: [MissionsService] })
export class MissionsModule {}
