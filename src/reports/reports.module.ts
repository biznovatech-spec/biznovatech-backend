import { Controller, Get, Injectable, Module, StreamableFile } from '@nestjs/common'
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import { z } from 'zod'
import { Current, Require, type Actor } from '../auth/session'
import { Database } from '../common/database'
import { QueryDto, csvEscape, dateRange } from '../common/validation'
import { financeTotals } from '../finances/finances.module'
import { projectScope } from '../projects/projects.module'

type Range = z.output<typeof dateRange>
@Injectable()
class ReportsService {
  constructor(private readonly db: Database) {}
  async get(actor: Actor, range: Range) {
    const period = { gte: range.from, lte: range.to }
    const timestamp = { gte: range.from, lt: new Date(+range.to + 86400000) }
    const orgId = actor.orgId
    const can = (permission: string) => actor.permissions.includes(permission)
    const [projects, missions, income, expenses, clients, team] = await Promise.all([
      can('projects.read') ? this.db.project.findMany({ where: { ...projectScope(actor), startOn: { lte: range.to }, endOn: { gte: range.from } },
        select: { id: true, name: true, progress: true, status: true, endOn: true, budget: true, currency: true,
          _count: { select: { tasks: true } }, tasks: { where: { status: 'DONE' }, select: { id: true } } },
      }) : [],
      can('missions.read') ? this.db.mission.groupBy({
        by: ['completedAt'], where: { orgId, dueOn: period, ...(can('missions.assign') ? {} : { assigneeId: actor.id }) }, _count: { _all: true },
      }) : [],
      can('finances.read') ? this.db.income.findMany({ where: { orgId, bookedOn: period } }) : [],
      can('finances.read') ? this.db.expense.findMany({ where: { orgId, bookedOn: period } }) : [],
      can('clients.read') ? this.db.client.findMany({ where: { orgId, createdAt: timestamp }, select: { createdAt: true } }) : [],
      can('team.read') ? this.db.user.findMany({ where: { orgId, active: true }, select: { name: true, id: true, _count: {
        select: { missions: { where: { dueOn: period, completedAt: null } }, tasks: { where: { dueOn: period, status: { not: 'DONE' } } } },
      } } }) : [],
    ])
    const clientsByMonth: Record<string, number> = {}
    for (const client of clients) {
      const month = client.createdAt.toISOString().slice(0, 7)
      clientsByMonth[month] = (clientsByMonth[month] ?? 0) + 1
    }
    return {
      projects: projects.map(({ tasks, ...project }) => ({ ...project, completedTasks: tasks.length })),
      missions: { total: missions.reduce((sum, row) => sum + row._count._all, 0), completed: missions.reduce((sum, row) => sum + (row.completedAt ? row._count._all : 0), 0) },
      finances: financeTotals(income, expenses), profitability: financeTotals(income, expenses, true),
      clients: Object.entries(clientsByMonth).sort(([a], [b]) => a.localeCompare(b)).map(([month, count]) => ({ month, count })),
      team,
    }
  }
}

@ApiTags('Reportes')
@ApiCookieAuth('m3_access')
@Controller('reports')
class ReportsController {
  constructor(private readonly service: ReportsService) {}
  @Get() @Require('reports.read')
  get(@Current() actor: Actor, @QueryDto(dateRange) range: Range) { return this.service.get(actor, range) }
  @Get('export') @Require('reports.read')
  async export(@Current() actor: Actor, @QueryDto(dateRange) range: Range) {
    const report = await this.service.get(actor, range)
    const rows: unknown[][] = [
      ['Indicador', 'Detalle', 'Valor', 'Moneda'],
      ['Misiones', 'Total', report.missions.total], ['Misiones', 'Completadas', report.missions.completed],
      ...report.projects.map((row) => ['Avance de proyecto (%)', row.name, row.progress]),
      ...report.finances.flatMap((row) => [
        ['Ingresos', 'Periodo', row.income, row.currency], ['Egresos', 'Periodo', row.expense, row.currency], ['Rentabilidad', 'Periodo', row.net, row.currency],
      ]),
      ...report.profitability.filter((row) => row.projectId).map((row) => ['Rentabilidad por proyecto', report.projects.find((project) => project.id === row.projectId)?.name ?? row.projectId, row.net, row.currency]),
      ...report.clients.map((row) => ['Clientes nuevos', row.month, row.count]),
      ...report.team.flatMap((row) => [['Misiones pendientes', row.name, row._count.missions], ['Tareas abiertas', row.name, row._count.tasks]]),
    ]
    const csv = '\uFEFF' + rows.map((row) => [row[0], row[1], row[2], row[3]].map(csvEscape).join(',')).join('\r\n')
    return new StreamableFile(Buffer.from(csv), { type: 'text/csv; charset=utf-8', disposition: 'attachment; filename="reportes-m3.csv"' })
  }
}

@Module({ controllers: [ReportsController], providers: [ReportsService] })
export class ReportsModule {}
