import { BadRequestException, Controller, Get, Injectable, Module, Param, Post, Put } from '@nestjs/common'
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import { FinanceKind, Prisma } from '@prisma/client'
import { z } from 'zod'
import { Current, Require, type Actor } from '../auth/session'
import { audit } from '../audit/audit'
import { Database } from '../common/database'
import { BodyDto, QueryDto, amount, currency, date, dateRange, found, id, optionalId, text, Validate } from '../common/validation'

const kind = z.enum(FinanceKind)
const category = z.strictObject({ kind, name: text(80) })
const form = z.strictObject({
  categoryId: id, projectId: optionalId, description: text(300), amount: amount.refine((value) => Number(value) > 0),
  currency, bookedOn: date, dueOn: date, settledOn: date.nullable().default(null),
}).refine((row) => row.dueOn >= row.bookedOn && (!row.settledOn || row.settledOn >= row.bookedOn),
  'El vencimiento y la liquidación deben ser posteriores o iguales al registro.')
const summaries = dateRange
type Range = z.output<typeof summaries>
type FinanceEntry = { currency: string; amount: Prisma.Decimal; settledOn: Date | null; projectId: string | null }

export function financeTotals(income: FinanceEntry[], expenses: FinanceEntry[], splitProject = false) {
  const totals = new Map<string, { currency: string; projectId: string | null; income: Prisma.Decimal; expense: Prisma.Decimal; receivable: Prisma.Decimal; payable: Prisma.Decimal }>()
  for (const [direction, entries] of [['income', income], ['expense', expenses]] as const) {
    for (const entry of entries) {
      const projectId = splitProject ? entry.projectId : null
      const key = `${entry.currency}/${projectId ?? ''}`
      const row = totals.get(key) ?? {
        currency: entry.currency, projectId, income: new Prisma.Decimal(0), expense: new Prisma.Decimal(0),
        receivable: new Prisma.Decimal(0), payable: new Prisma.Decimal(0),
      }
      row[direction] = row[direction].plus(entry.amount)
      if (!entry.settledOn) {
        const due = direction === 'income' ? 'receivable' : 'payable'
        row[due] = row[due].plus(entry.amount)
      }
      totals.set(key, row)
    }
  }
  return [...totals.values()].map((row) => ({ ...row, net: row.income.minus(row.expense) }))
}

@Injectable()
class FinanceService {
  constructor(private readonly db: Database) {}
  categories(actor: Actor) {
    return this.db.financialCategory.findMany({ where: { orgId: actor.orgId }, orderBy: [{ kind: 'asc' }, { name: 'asc' }] })
  }
  category(actor: Actor, data: z.output<typeof category>) {
    return this.db.$transaction(async (db) => {
      const row = await db.financialCategory.create({ data: { ...data, orgId: actor.orgId } })
      await audit(db, actor, 'financial-category', row.id, 'CREATED', row.name)
      return row
    })
  }
  async report(actor: Actor, range: Range) {
    const where = { orgId: actor.orgId, bookedOn: { gte: range.from, lte: range.to } }
    const include = { category: { select: { name: true } }, project: { select: { id: true, name: true } } }
    const orderBy = { bookedOn: 'desc' as const }
    const [income, expenses, projects] = await Promise.all([
      this.db.income.findMany({ where, include, orderBy }), this.db.expense.findMany({ where, include, orderBy }),
      this.db.project.findMany({ where: { orgId: actor.orgId }, select: { id: true, name: true, budget: true, currency: true }, orderBy: { name: 'asc' } }),
    ])
    return { income, expenses, projects, totals: financeTotals(income, expenses), byProject: financeTotals(income, expenses, true) }
  }
  save(actor: Actor, kind: FinanceKind, body: z.output<typeof form>, entryId?: string) {
    return this.db.$transaction(async (db) => {
      found(await db.financialCategory.findFirst({ where: { id: body.categoryId, orgId: actor.orgId, kind }, select: { id: true } }))
      if (body.projectId) {
        const project = found(await db.project.findFirst({ where: { id: body.projectId, orgId: actor.orgId }, select: { currency: true } }))
        if (project.currency !== body.currency) throw new BadRequestException('Usa la moneda del proyecto para sus movimientos.')
      }
      const orgId = actor.orgId
      const row = kind === 'INCOME'
        ? entryId ? await db.income.update({ where: { id: entryId, orgId }, data: body }) : await db.income.create({ data: { ...body, orgId } })
        : entryId ? await db.expense.update({ where: { id: entryId, orgId }, data: body }) : await db.expense.create({ data: { ...body, orgId } })
      await audit(db, actor, kind.toLowerCase(), row.id, entryId ? 'UPDATED' : 'CREATED', row.description)
      return row
    })
  }
}

@ApiTags('Finanzas')
@ApiCookieAuth('m3_access')
@Controller('finances')
class FinanceController {
  constructor(private readonly service: FinanceService) {}
  @Get() @Require('finances.read')
  report(@Current() actor: Actor, @QueryDto(summaries) range: Range) { return this.service.report(actor, range) }
  @Get('categories') @Require('finances.read')
  categories(@Current() actor: Actor) { return this.service.categories(actor) }
  @Post('categories') @Require('finances.write')
  category(@Current() actor: Actor, @BodyDto(category) data: z.output<typeof category>) { return this.service.category(actor, data) }
  @Post(':kind') @Require('finances.write')
  create(@Current() actor: Actor, @Param('kind', new Validate(kind)) type: FinanceKind, @BodyDto(form) body: z.output<typeof form>) { return this.service.save(actor, type, body) }
  @Put(':kind/:id') @Require('finances.write')
  edit(@Current() actor: Actor, @Param('kind', new Validate(kind)) type: FinanceKind, @Param('id', new Validate(id)) entryId: string, @BodyDto(form) body: z.output<typeof form>) { return this.service.save(actor, type, body, entryId) }
}

@Module({ controllers: [FinanceController], providers: [FinanceService] })
export class FinancesModule {}
