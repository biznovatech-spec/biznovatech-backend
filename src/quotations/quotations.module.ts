import { ConflictException, Controller, Get, Injectable, Module, Param, Post, Put, StreamableFile } from '@nestjs/common'
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import { ProjectType, QuotationStatus } from '@prisma/client'
import PDFDocument from 'pdfkit'
import { z } from 'zod'
import { Current, Require, type Actor } from '../auth/session'
import { audit } from '../audit/audit'
import { Database } from '../common/database'
import { BodyDto, amount, currency, date, found, id, notes, text, Validate } from '../common/validation'
import { quotationTotals } from './quotation-money'

const pct = amount.refine((amount) => Number(amount) <= 100, 'Ingresa un porcentaje entre 0 y 100.').default('0')
const item = z.strictObject({ description: text(160), quantity: amount.refine((value) => Number(value) > 0 && Number(value) < 1e8), unitPrice: amount })
const form = z.strictObject({
  title: text(), clientId: id, notes, currency, status: z.enum(QuotationStatus).default('DRAFT'),
  discountPct: pct, taxPct: pct, validUntil: date, items: z.array(item).min(1).max(50),
}).refine((data) => quotationTotals(data.items, data.discountPct, data.taxPct).total.lt(1e14), 'El importe supera el máximo permitido.')
const conversion = z.strictObject({ type: z.enum(ProjectType), startOn: date, endOn: date })
  .refine((row) => row.endOn >= row.startOn, { path: ['endOn'], message: 'El fin debe ser posterior al inicio.' })
const include = { client: { select: { name: true, id: true, taxId: true } }, items: { orderBy: { position: 'asc' as const } } }

function withTotal<T extends { items: Parameters<typeof quotationTotals>[0]; discountPct: Parameters<typeof quotationTotals>[1]; taxPct: Parameters<typeof quotationTotals>[2] }>(row: T) {
  return { ...row, totals: quotationTotals(row.items, row.discountPct, row.taxPct) }
}

@Injectable()
class QuotesService {
  constructor(private readonly db: Database) {}
  async list(actor: Actor) {
    return (await this.db.quotation.findMany({ where: { orgId: actor.orgId }, include, orderBy: { createdAt: 'desc' } })).map(withTotal)
  }
  async detail(actor: Actor, quotationId: string) {
    return withTotal(found(await this.db.quotation.findFirst({ where: { id: quotationId, orgId: actor.orgId }, include })))
  }
  save(actor: Actor, input: z.output<typeof form>, quoteId?: string) {
    const { items, ...body } = input
    return this.db.$transaction(async (db) => {
      const existing = quoteId ? found(await db.quotation.findFirst({ where: { id: quoteId, orgId: actor.orgId } })) : null
      if (existing?.projectId) throw new ConflictException('La cotización ya se convirtió en proyecto.')
      found(await db.client.findFirst({ where: { orgId: actor.orgId, id: body.clientId, ...(existing?.clientId === body.clientId ? {} : { archivedAt: null }) } }))
      const rows = items.map((item, position) => ({ ...item, position }))
      const quote = existing
        ? await db.quotation.update({ where: { id: existing.id, orgId: actor.orgId, AND: [{ projectId: null }] }, data: { ...body, items: { deleteMany: {}, create: rows } }, include })
        : await db.quotation.create({ data: { ...body, orgId: actor.orgId, items: { create: rows } }, include })
      await audit(db, actor, 'quotation', quote.id, existing ? 'UPDATED' : 'CREATED', quote.title)
      return withTotal(quote)
    })
  }
  convert(actor: Actor, quoteId: string, body: z.output<typeof conversion>) {
    return this.db.$transaction(async (db) => {
      const quote = found(await db.quotation.findFirst({ where: { id: quoteId, orgId: actor.orgId }, include }))
      if (quote.projectId) return found(await db.project.findFirst({ where: { id: quote.projectId, orgId: actor.orgId } }))
      if (quote.status !== 'APPROVED') throw new ConflictException('Aprueba la cotización antes de convertirla.')
      const total = quotationTotals(quote.items, quote.discountPct, quote.taxPct).total
      const project = await db.project.create({ data: {
        ...body, orgId: actor.orgId, clientId: quote.clientId, name: quote.title,
        scope: quote.items.map((line) => line.description).join('\n').slice(0, 5000), description: quote.notes,
        budget: total, currency: quote.currency, members: { create: { userId: actor.id, lead: true } },
      } })
      const linked = await db.quotation.updateMany({ where: { id: quoteId, orgId: actor.orgId, status: 'APPROVED', projectId: null }, data: { projectId: project.id } })
      if (!linked.count) throw new ConflictException('La cotización cambió mientras se creaba el proyecto.')
      await audit(db, actor, 'quotation', quoteId, 'CONVERTED', quote.title, { projectId: project.id })
      await audit(db, actor, 'project', project.id, 'CREATED', project.name, { quotationId: quoteId })
      return project
    })
  }

  async pdf(actor: Actor, quoteId: string) {
    const [quote, org] = await Promise.all([this.detail(actor, quoteId), this.db.organization.findUniqueOrThrow({ where: { id: actor.orgId } })])
    const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: quote.title, Author: org.name } })
    doc.fillColor('#1289D0').fontSize(13).text(org.name)
    doc.moveDown().fillColor('#0B1929').fontSize(26).text('Cotización')
    doc.moveDown(0.4).fontSize(16).text(quote.title)
    doc.moveDown().fontSize(11).text(`Cliente: ${quote.client.name} · ${quote.client.taxId}`)
    doc.text(`Vigencia: ${quote.validUntil.toISOString().slice(0, 10)} · Moneda: ${quote.currency}`)
    doc.moveDown(1.5)
    quote.items.forEach((line, index) => {
      if (doc.y > 725) doc.addPage()
      doc.fontSize(11).fillColor('#0B1929').text(line.description)
      doc.fontSize(10).fillColor('#31536b').text(`${line.quantity} × ${line.unitPrice.toFixed(2)}   |   ${quote.currency} ${quote.totals.lines[index].toFixed(2)}`)
      doc.moveDown(0.6)
    })
    if (doc.y > 645) doc.addPage()
    doc.moveDown().fillColor('#0B1929').fontSize(11)
    doc.text(`Subtotal: ${quote.currency} ${quote.totals.subtotal.toFixed(2)}`, { align: 'right' })
    doc.text(`Descuento (${quote.discountPct}%): ${quote.totals.discount.toFixed(2)}`, { align: 'right' })
    doc.text(`Impuesto (${quote.taxPct}%): ${quote.totals.tax.toFixed(2)}`, { align: 'right' })
    doc.font('Helvetica-Bold').text(`Total: ${quote.currency} ${quote.totals.total.toFixed(2)}`, { align: 'right' })
    if (quote.notes) doc.moveDown(2).font('Helvetica').text(quote.notes)
    doc.end()
    return new StreamableFile(doc, { type: 'application/pdf', disposition: `attachment; filename="cotizacion-${quote.id}.pdf"` })
  }
}

@ApiTags('Cotizaciones')
@ApiCookieAuth('m3_access')
@Controller('quotations')
class QuotesController {
  constructor(private readonly service: QuotesService) {}
  @Get() @Require('quotations.read')
  list(@Current() actor: Actor) { return this.service.list(actor) }
  @Get(':id') @Require('quotations.read')
  detail(@Current() actor: Actor, @Param('id', new Validate(id)) quoteId: string) { return this.service.detail(actor, quoteId) }
  @Post() @Require('quotations.write')
  add(@Current() actor: Actor, @BodyDto(form) body: z.output<typeof form>) { return this.service.save(actor, body) }
  @Put(':id') @Require('quotations.write')
  edit(@Current() actor: Actor, @Param('id', new Validate(id)) quoteId: string, @BodyDto(form) body: z.output<typeof form>) { return this.service.save(actor, body, quoteId) }
  @Post(':id/project') @Require('quotations.write', 'projects.write')
  convert(@Current() actor: Actor, @Param('id', new Validate(id)) quoteId: string, @BodyDto(conversion) body: z.output<typeof conversion>) { return this.service.convert(actor, quoteId, body) }
  @Get(':id/pdf') @Require('quotations.read')
  pdf(@Current() actor: Actor, @Param('id', new Validate(id)) quoteId: string) { return this.service.pdf(actor, quoteId) }
}

@Module({ controllers: [QuotesController], providers: [QuotesService] })
export class QuotationsModule {}
