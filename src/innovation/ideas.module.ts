import { BadRequestException, ConflictException, Controller, ForbiddenException, Get, Injectable, Module, Param, Post, Put } from '@nestjs/common'
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import { IdeaDecision, ProductType } from '@prisma/client'
import { z } from 'zod'
import { Current, Require, type Actor } from '../auth/session'
import { audit } from '../audit/audit'
import { Database } from '../common/database'
import { amount, BodyDto, date, found, id, notes, text, Validate } from '../common/validation'
import { defaultCriteria, majority, outcome, weightedScore } from './decision'
import { createProduct, ideaScope, ids, peopleIn, person, words } from './shared'

const moneyEstimate = z.union([amount, z.literal('')]).default('')
const brief = z.strictObject({
  problem: notes, audience: notes, value: notes, differentiation: notes,
  functions: notes, mvp: notes, future: notes, platforms: words,
  revenue: notes, monetization: words, price: moneyEstimate, market: notes, acquisition: notes, scale: notes,
  investment: moneyEstimate, development: moneyEstimate, infrastructure: moneyEstimate, marketing: moneyEstimate,
  maintenance: moneyEstimate, expectedRevenue: moneyEstimate, optimistic: notes, moderate: notes, conservative: notes,
  breakEven: notes, recovery: notes, technologies: words, complexity: notes, people: notes, time: notes, dependencies: notes, risks: notes,
})
const form = z.strictObject({ name: text(), category: text(100), description: text(4000), authorIds: ids, brief })
const criteria = z.array(z.strictObject({
  key: z.string().regex(/^[a-z][a-z0-9_-]{1,35}$/), label: text(90), weight: z.number().int().min(1).max(100),
})).min(1).max(20).refine((values) => new Set(values.map((item) => item.key)).size === values.length, 'Los criterios deben ser únicos.')
const settings = z.strictObject({ criteria, approvals: z.number().int().min(1).max(100).nullable() })
const evaluation = z.strictObject({ scores: z.record(z.string(), z.number().int().min(1).max(5)), comment: notes })
const ballot = z.strictObject({ decision: z.enum(IdeaDecision), comment: notes })
const convert = z.strictObject({ type: z.enum(ProductType), startOn: date, launchOn: date })
  .refine((input) => input.launchOn >= input.startOn, 'El lanzamiento debe ser posterior al inicio.')
const comment = z.strictObject({ body: text(3000) })
const editable = ['DRAFT', 'CHANGES', 'POSTPONED', 'REJECTED']
const authors = { include: { user: person } }
const listFields = {
  id: true, name: true, description: true, category: true, status: true, updatedAt: true,
  creatorId: true, authors, product: { select: { id: true } },
} as const

@Injectable()
class IdeasService {
  constructor(private readonly db: Database) {}
  list(actor: Actor) {
    return this.db.innovationIdea.findMany({ where: ideaScope(actor), select: listFields, orderBy: { updatedAt: 'desc' } })
  }
  async detail(actor: Actor, id: string) {
    const idea = found(await this.db.innovationIdea.findFirst({
      where: { ...ideaScope(actor), id }, include: {
        authors, product: { select: { id: true, name: true } }, evaluations: { include: { user: person } }, votes: { include: { user: person } },
        comments: { include: { author: person }, orderBy: { createdAt: 'desc' } },
      },
    }))
    const evaluations = idea.evaluations.filter((entry) => entry.round === idea.round)
    return { ...idea, score: evaluations.length ? Math.round(evaluations.reduce((sum, row) => sum + Number(row.weightedScore), 0) / evaluations.length * 100) / 100 : null }
  }
  save(actor: Actor, body: z.output<typeof form>, ideaId?: string) {
    return this.db.$transaction(async (db) => {
      const current = ideaId ? found(await db.innovationIdea.findFirst({ where: { ...ideaScope(actor), id: ideaId, authors: { some: { userId: actor.id } } } })) : null
      if (current && !editable.includes(current.status)) throw new ConflictException('Esta versión de la idea está en decisión o cerrada.')
      const { authorIds, ...details } = body
      const people = [...new Set([...(current ? [current.creatorId] : [actor.id]), ...authorIds])]
      await peopleIn(db, actor.orgId, people, false)
      const draft = current
        ? await db.innovationIdea.update({ where: { id: current.id, status: current.status, round: current.round }, data: { ...details, authors: { deleteMany: {}, create: people.map((userId) => ({ userId })) } } })
        : await db.innovationIdea.create({ data: { ...details, orgId: actor.orgId, creatorId: actor.id, authors: { create: people.map((userId) => ({ userId })) } } })
      await audit(db, actor, 'innovation-idea', draft.id, current ? 'UPDATED' : 'CREATED', draft.name)
      return draft
    })
  }
  submit(actor: Actor, id: string) {
    return this.db.$transaction(async (db) => {
      const idea = found(await db.innovationIdea.findFirst({ where: { id, orgId: actor.orgId, authors: { some: { userId: actor.id } } } }))
      if (!editable.includes(idea.status)) throw new ConflictException('La idea ya se envió a evaluación.')
      const settings = await db.innovationSettings.findUnique({ where: { orgId: actor.orgId } })
      const reviewers = await db.user.findMany({ where: { orgId: actor.orgId, active: true, role: { key: 'PARTNER' } }, select: { id: true } })
      const required = settings?.approvals ?? majority(reviewers.length)
      if (!reviewers.length || required > reviewers.length) throw new ConflictException('Ajusta la regla de aprobación al número de socios activos.')
      const row = await db.innovationIdea.update({ where: { id, status: idea.status, round: idea.round }, data: {
        status: 'PROPOSED', round: { increment: 1 }, criteria: settings?.criteria as z.output<typeof criteria> ?? defaultCriteria, approvals: required,
      } })
      await db.notification.createMany({ data: reviewers.filter(({ id }) => id !== actor.id).map(({ id }) => ({ userId: id, text: `Nueva propuesta por evaluar: ${idea.name}` })) })
      await audit(db, actor, 'innovation-idea', id, 'SUBMITTED', idea.name, { round: row.round, approvals: required })
      return row
    })
  }
  evaluate(actor: Actor, id: string, data: z.output<typeof evaluation>) {
    return this.db.$transaction(async (db) => {
      if (actor.roleKey !== 'PARTNER') throw new ForbiddenException('Las evaluaciones están reservadas a socios.')
      const idea = found(await db.innovationIdea.findFirst({ where: { id, orgId: actor.orgId } }))
      if (idea.status !== 'PROPOSED' && idea.status !== 'EVALUATION') throw new ConflictException('La ronda de evaluación está cerrada.')
      const weights = criteria.parse(idea.criteria)
      if (Object.keys(data.scores).length !== weights.length || !weights.every(({ key }) => Object.hasOwn(data.scores, key))) {
        throw new BadRequestException('Califica todos los criterios de la ronda.')
      }
      const weighted = weightedScore(weights, data.scores)
      const evaluation = await db.ideaEvaluation.upsert({
        where: { ideaId_userId_round: { ideaId: id, userId: actor.id, round: idea.round } },
        create: { ideaId: id, userId: actor.id, round: idea.round, ...data, weightedScore: weighted },
        update: { ...data, weightedScore: weighted },
      })
      await db.innovationIdea.update({ where: { id, status: idea.status, round: idea.round }, data: { status: 'EVALUATION' } })
      await audit(db, actor, 'innovation-idea', id, 'EVALUATED', idea.name, { round: idea.round, score: weighted })
      return evaluation
    }, { isolationLevel: 'Serializable' })
  }
  vote(actor: Actor, id: string, data: z.output<typeof ballot>) {
    return this.db.$transaction(async (db) => {
      if (actor.roleKey !== 'PARTNER') throw new ForbiddenException('La decisión está reservada a socios.')
      const idea = found(await db.innovationIdea.findFirst({ where: { id, orgId: actor.orgId } }))
      if ((idea.status !== 'PROPOSED' && idea.status !== 'EVALUATION') || !idea.approvals) throw new ConflictException('La ronda de votación está cerrada.')
      await db.ideaVote.upsert({
        where: { ideaId_userId_round: { ideaId: id, userId: actor.id, round: idea.round } },
        create: { ideaId: id, userId: actor.id, round: idea.round, ...data }, update: data,
      })
      const votes = await db.ideaVote.findMany({ where: { ideaId: id, round: idea.round, user: { active: true, role: { key: 'PARTNER' } } } })
      const status = outcome(votes.map((row) => row.decision), idea.approvals)
      const updated = await db.innovationIdea.update({ where: { id, status: idea.status, round: idea.round }, data: { status } })
      await db.notification.create({ data: { userId: idea.creatorId, text: `Se registró una decisión sobre «${idea.name}»${status === 'EVALUATION' ? '.' : ` · ${({ APPROVED: 'Aprobada', REJECTED: 'Rechazada', CHANGES: 'Requiere mejoras', POSTPONED: 'Pospuesta' })[status]}.`}` } })
      await audit(db, actor, 'innovation-idea', id, 'VOTED', idea.name, { decision: data.decision, round: idea.round, status, comment: data.comment })
      return updated
    }, { isolationLevel: 'Serializable' })
  }
  convert(actor: Actor, id: string, input: z.output<typeof convert>) {
    return this.db.$transaction(async (db) => {
      const idea = found(await db.innovationIdea.findFirst({ where: { id, orgId: actor.orgId }, include: { product: true } }))
      if (idea.product) return idea.product
      if (idea.status !== 'APPROVED') throw new ConflictException('Aprueba la idea antes de convertirla.')
      const original = brief.parse(idea.brief)
      const product = await createProduct(db, actor, {
        ...input, ideaId: id, name: idea.name, description: idea.description, ownerId: actor.id,
        objectives: original.value, scope: original.mvp || original.functions, audience: original.audience, technology: original.technologies,
      }, [], original.monetization)
      await db.innovationIdea.update({ where: { id, status: 'APPROVED' }, data: { status: 'CONVERTED' } })
      await audit(db, actor, 'innovation-idea', id, 'CONVERTED', idea.name, { productId: product.id })
      return product
    }, { isolationLevel: 'Serializable' })
  }
}

@ApiTags('Innovación · Ideas') @ApiCookieAuth('m3_access')
@Controller('innovation/ideas')
class IdeasController {
  constructor(private readonly service: IdeasService, private readonly db: Database) {}
  @Get() @Require('innovation.read') list(@Current() actor: Actor) { return this.service.list(actor) }
  @Get('settings') @Require('innovation.read', 'innovation.approve')
  async settings(@Current() actor: Actor) {
    return await this.db.innovationSettings.findUnique({ where: { orgId: actor.orgId } }) ?? { criteria: defaultCriteria, approvals: null }
  }
  @Put('settings') @Require('innovation.read', 'innovation.approve')
  updateSettings(@Current() actor: Actor, @BodyDto(settings) data: z.output<typeof settings>) {
    return this.db.$transaction(async (db) => {
      const count = await db.user.count({ where: { orgId: actor.orgId, active: true, role: { key: 'PARTNER' } } })
      if (data.approvals !== null && data.approvals > count) throw new BadRequestException('El umbral supera el número de socios activos.')
      const row = await db.innovationSettings.upsert({ where: { orgId: actor.orgId }, create: { ...data, orgId: actor.orgId }, update: data })
      await audit(db, actor, 'innovation-settings', actor.orgId, 'UPDATED', 'Criterios y regla de aprobación', data)
      return row
    })
  }
  @Get(':id') @Require('innovation.read') detail(@Current() actor: Actor, @Param('id', new Validate(id)) idea: string) { return this.service.detail(actor, idea) }
  @Post() @Require('innovation.read', 'innovation.ideas')
  create(@Current() actor: Actor, @BodyDto(form) data: z.output<typeof form>) { return this.service.save(actor, data) }
  @Put(':id') @Require('innovation.read', 'innovation.ideas')
  edit(@Current() actor: Actor, @Param('id', new Validate(id)) idea: string, @BodyDto(form) data: z.output<typeof form>) { return this.service.save(actor, data, idea) }
  @Post(':id/submit') @Require('innovation.read', 'innovation.ideas')
  submit(@Current() actor: Actor, @Param('id', new Validate(id)) idea: string) { return this.service.submit(actor, idea) }
  @Put(':id/evaluation') @Require('innovation.read', 'innovation.vote')
  evaluate(@Current() actor: Actor, @Param('id', new Validate(id)) idea: string, @BodyDto(evaluation) data: z.output<typeof evaluation>) { return this.service.evaluate(actor, idea, data) }
  @Put(':id/vote') @Require('innovation.read', 'innovation.vote')
  vote(@Current() actor: Actor, @Param('id', new Validate(id)) idea: string, @BodyDto(ballot) data: z.output<typeof ballot>) { return this.service.vote(actor, idea, data) }
  @Post(':id/product') @Require('innovation.read', 'innovation.approve')
  convert(@Current() actor: Actor, @Param('id', new Validate(id)) idea: string, @BodyDto(convert) data: z.output<typeof convert>) { return this.service.convert(actor, idea, data) }
  @Post(':id/comments') @Require('innovation.read')
  async comment(@Current() actor: Actor, @Param('id', new Validate(id)) idea: string, @BodyDto(comment) data: z.output<typeof comment>) {
    found(await this.db.innovationIdea.findFirst({ where: { ...ideaScope(actor), id: idea } }))
    return this.db.innovationComment.create({ data: { ideaId: idea, authorId: actor.id, body: data.body }, include: { author: person } })
  }
}

@Module({ controllers: [IdeasController], providers: [IdeasService] })
export class IdeasModule {}
