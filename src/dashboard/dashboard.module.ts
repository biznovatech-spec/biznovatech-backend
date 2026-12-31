import { Controller, Get, Injectable, Module } from '@nestjs/common'
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import { DateTime } from 'luxon'
import { Current, Require, type Actor } from '../auth/session'
import { Database } from '../common/database'
import { ZONE } from '../common/validation'
import { occurrences } from '../calendar/occurrences'
import { financeTotals } from '../finances/finances.module'
import { projectScope } from '../projects/projects.module'

@Injectable()
class DashboardService {
  constructor(private readonly db: Database) {}
  async get(actor: Actor) {
    const now = DateTime.now().setZone(ZONE)
    const next = now.plus({ days: 14 })
    const today = new Date(now.toISODate()!)
    const financialPeriod = { orgId: actor.orgId, bookedOn: { gte: new Date(now.startOf('month').toISODate()!), lte: today } }
    const permit = (permission: string) => actor.permissions.includes(permission)
    const recent = await Promise.all([
      permit('missions.read') ? this.db.mission.findMany({ where: { orgId: actor.orgId, assigneeId: actor.id, dueOn: today } }) : [],
      permit('projects.read') ? this.db.project.count({ where: { ...projectScope(actor), status: 'ACTIVE' } }) : null,
      permit('clients.read') ? this.db.client.count({ where: { orgId: actor.orgId, archivedAt: null } }) : null,
      permit('calendar.read') ? this.db.calendarEvent.findMany({ where: {
        orgId: actor.orgId, type: 'MEETING', startAt: { lt: next.toJSDate() }, AND: [
          { OR: [{ ownerId: actor.id }, { shared: true }, { participants: { some: { userId: actor.id } } }] },
          { OR: [{ endAt: { gte: now.toJSDate() } }, { recurrence: { not: 'NONE' }, repeatsUntil: { gte: today } }] },
        ],
      } }) : [],
      permit('missions.read') ? this.db.mission.count({ where: { orgId: actor.orgId, assigneeId: actor.id, completedAt: null } }) : null,
      permit('finances.read') ? this.db.income.findMany({ where: financialPeriod }) : [],
      permit('finances.read') ? this.db.expense.findMany({ where: financialPeriod }) : [],
      permit('projects.read') ? this.db.deliverable.findMany({
        where: { project: projectScope(actor), deliveredAt: null, dueOn: { gte: today, lte: new Date(next.toISODate()!) } },
        orderBy: { dueOn: 'asc' }, take: 10, include: { project: { select: { name: true } } },
      }) : [],
      this.db.auditLog.findMany({
        where: { orgId: actor.orgId, ...(actor.roleKey === 'PARTNER' ? {} : { actorId: actor.id }) },
        include: { actor: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, take: 10,
      }),
    ] as const)
    const [missions, activeProjects, clients, events, pending, income, expenses, deliverables, activity] = recent
    return { missions, activeProjects, clients, pending, deliverables, activity,
      finances: permit('finances.read') ? financeTotals(income, expenses) : null,
      meetings: events.flatMap((event) => occurrences(event, now, next)).sort((a, b) => +a.startAt - +b.startAt).slice(0, 10),
    }
  }
}

@ApiTags('Dashboard')
@ApiCookieAuth('m3_access')
@Controller('dashboard')
class DashboardController {
  constructor(private readonly service: DashboardService) {}
  @Get() @Require('dashboard.read')
  get(@Current() actor: Actor) { return this.service.get(actor) }
}

@Module({ controllers: [DashboardController], providers: [DashboardService] })
export class DashboardModule {}
