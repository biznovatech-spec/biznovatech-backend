import { ConflictException, Controller, Get, Module, Param, Put } from '@nestjs/common'
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { Current, Require, type Actor } from '../auth/session'
import { audit } from '../audit/audit'
import { Database } from '../common/database'
import { amount, BodyDto, currency, found, id, notes, QueryDto, text, Validate } from '../common/validation'
import { can, productScope } from './shared'

const month = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/).transform((value) => new Date(`${value}-01T00:00:00Z`))
const optionalMoney = amount.nullable().default(null)
const count = z.number().int().min(0).max(2147483647).nullable().default(null)
const metric = z.strictObject({
  month, currency, registered: count, active: count, revenue: optionalMoney, expense: optionalMoney, recurring: optionalMoney,
  custom: z.array(z.strictObject({ name: text(80), value: z.number().finite().min(-1e12).max(1e12), unit: z.string().trim().max(30).default('') })).max(40).default([]), note: notes,
}).refine((row) => row.active === null || row.registered === null || row.active <= row.registered, 'Los usuarios activos no pueden superar los registrados.')
  .refine((row) => row.revenue === null || row.recurring === null || Number(row.recurring) <= Number(row.revenue), 'El ingreso recurrente no puede superar el ingreso total.')
  .refine((row) => [row.registered, row.active, row.revenue, row.expense, row.recurring].some((value) => value !== null) || row.custom.length > 0, 'Registra al menos una métrica.')
const period = z.strictObject({ month, compare: month })
type Metrics = { currency: string; registered: number | null; active: number | null; revenue: Prisma.Decimal | null; recurring: Prisma.Decimal | null; expense: Prisma.Decimal | null }

function summary<T extends keyof Metrics>(rows: Metrics[], field: T) {
  const values = rows.flatMap((row) => row[field] === null ? [] : [row[field]])
  if (field === 'registered' || field === 'active') return values.length ? values.reduce<number>((sum, value) => sum + Number(value), 0) : null
  return values.length ? values.reduce((sum, value) => sum.plus(value as Prisma.Decimal), new Prisma.Decimal(0)) : null
}

function totals(rows: Metrics[]) {
  return [...new Set(rows.map((row) => row.currency))].map((currency) => {
    const list = rows.filter((row) => row.currency === currency)
    const revenue = summary(list, 'revenue') as Prisma.Decimal | null
    const expense = summary(list, 'expense') as Prisma.Decimal | null
    return { currency, revenue, expense, recurring: summary(list, 'recurring'), profit: revenue !== null && expense !== null ? revenue.minus(expense) : null }
  })
}

function present<T extends Metrics>(metric: T, finance: boolean) {
  return { ...metric, revenue: finance ? metric.revenue : null, expense: finance ? metric.expense : null, recurring: finance ? metric.recurring : null,
    custom: finance && 'custom' in metric ? metric.custom : [], note: finance && 'note' in metric ? metric.note : '' }
}

@ApiTags('Innovación · Portafolio') @ApiCookieAuth('m3_access')
@Controller('innovation/portfolio')
class PortfolioController {
  constructor(private readonly db: Database) {}

  @Get() @Require('innovation.read')
  async list(@Current() actor: Actor, @QueryDto(period) range: z.output<typeof period>) {
    const finance = can(actor, 'innovation.finance')
    const year = range.month.getUTCFullYear()
    const yearStart = new Date(Date.UTC(year, 0, 1))
    const yearEnd = new Date(Date.UTC(year + 1, 0, 1))
    const rows = await this.db.product.findMany({ where: { ...productScope(actor), type: 'COMMERCIAL', deployedOn: { not: null } }, include: {
      businessModels: true, metrics: { where: { OR: [{ month: range.compare }, { month: { gte: yearStart, lt: yearEnd } }] }, orderBy: { month: 'desc' } },
    }, orderBy: { updatedAt: 'desc' } })
    const current = rows.flatMap((row) => row.metrics.filter((metric) => +metric.month === +range.month))
    const comparison = rows.flatMap((row) => row.metrics.filter((metric) => +metric.month === +range.compare))
    const annual = rows.flatMap((row) => row.metrics.filter((metric) => metric.month >= yearStart && metric.month < yearEnd))
    const a = totals(current)
    const b = totals(comparison)
    return {
      deployed: rows.length, operational: rows.filter((row) => ['DEPLOYED', 'MAINTENANCE'].includes(row.status)).length,
      registered: summary(current, 'registered'), active: summary(current, 'active'),
      comparedRegistered: summary(comparison, 'registered'), comparedActive: summary(comparison, 'active'),
      coverage: { current: current.length, compare: comparison.length },
      current: finance ? a : null, compare: finance ? b : null, annual: finance ? totals(annual) : null,
      growth: finance ? a.map(({ currency, revenue }) => {
        const previous = b.find((row) => row.currency === currency)?.revenue
        return { currency, change: revenue && previous?.gt(0) ? revenue.minus(previous).mul(100).div(previous).toDecimalPlaces(2) : null }
      }) : null,
      products: rows.map(({ metrics, ...row }) => {
        const month = metrics.find((metric) => +metric.month === +range.month)
        return { ...row, metric: month ? present(month, finance) : null }
      }),
    }
  }
  @Get(':id') @Require('innovation.read')
  async product(@Current() actor: Actor, @Param('id', new Validate(id)) productId: string) {
    const { metrics, ...product } = found(await this.db.product.findFirst({
      where: { ...productScope(actor), id: productId, deployedOn: { not: null }, type: 'COMMERCIAL' },
      include: { businessModels: true, metrics: { orderBy: { month: 'desc' } } },
    }))
    return { ...product, metrics: metrics.map((metric) => present(metric, can(actor, 'innovation.finance'))) }
  }
  @Put(':id/metrics') @Require('innovation.read', 'innovation.finance')
  record(@Current() actor: Actor, @Param('id', new Validate(id)) productId: string, @BodyDto(metric) data: z.output<typeof metric>) {
    return this.db.$transaction(async (db) => {
      const product = found(await db.product.findFirst({ where: { ...productScope(actor), id: productId, type: 'COMMERCIAL', deployedOn: { not: null } } }))
      const where = { productId_month: { productId, month: data.month } }
      const current = await db.productMetric.findUnique({ where })
      if (current?.source === 'INTEGRATION') throw new ConflictException('Este periodo es administrado por una integración.')
      const entry = await db.productMetric.upsert({ where, create: { ...data, productId, source: 'MANUAL' }, update: data })
      await audit(db, actor, 'innovation-metric', entry.id, current ? 'UPDATED' : 'CREATED', product.name, { month: data.month.toISOString().slice(0, 7), source: 'MANUAL' })
      return entry
    }, { isolationLevel: 'Serializable' })
  }
}

@Module({ controllers: [PortfolioController] })
export class PortfolioModule {}
