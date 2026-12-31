import { Controller, Get, Injectable, Module, Param, Patch, Post, Put } from '@nestjs/common'
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import { ClientType } from '@prisma/client'
import { z } from 'zod'
import { Current, Require, type Actor } from '../auth/session'
import { audit } from '../audit/audit'
import { Database } from '../common/database'
import { BodyDto, QueryDto, email, found, id, notes, text, Validate } from '../common/validation'

const contact = z.strictObject({
  name: text(120), email: z.union([email, z.literal('')]).default(''),
  phone: z.string().trim().max(30).default(''), title: z.string().trim().max(100).default(''),
})
const form = z.strictObject({
  ...contact.omit({ title: true }).shape, type: z.enum(ClientType), taxId: z.string().regex(/^\d+$/),
  address: z.string().trim().max(300).default(''), notes, contacts: z.array(contact).max(30).default([]),
}).refine((client) => client.taxId.length === (client.type === 'PERSON' ? 8 : 11), { path: ['taxId'], message: 'El DNI tiene 8 dígitos y el RUC tiene 11.' })
const list = z.strictObject({ q: z.string().trim().max(120).optional(), state: z.enum(['active', 'archived', 'all']).default('active'), type: z.enum(ClientType).optional() })
const archive = z.strictObject({ archived: z.boolean() })

@Injectable()
class ClientsService {
  constructor(private readonly db: Database) {}
  list(actor: Actor, filter: z.output<typeof list>) {
    return this.db.client.findMany({ where: {
      orgId: actor.orgId, type: filter.type,
      archivedAt: filter.state === 'active' ? null : filter.state === 'archived' ? { not: null } : undefined,
      ...(filter.q ? { OR: [{ name: { contains: filter.q, mode: 'insensitive' } }, { taxId: { contains: filter.q } }] } : {}),
    }, include: { contacts: true, _count: { select: { projects: true } } }, orderBy: { name: 'asc' } })
  }
  async detail(actor: Actor, clientId: string) {
    const data = found(await this.db.client.findFirst({ where: { id: clientId, orgId: actor.orgId }, include: {
      contacts: true,
      projects: actor.permissions.includes('projects.read') ? { where: { orgId: actor.orgId }, select: { id: true, name: true, status: true, createdAt: true } } : undefined,
      quotations: actor.permissions.includes('quotations.read') ? { where: { orgId: actor.orgId }, select: { id: true, title: true, status: true, createdAt: true } } : undefined,
    } }))
    const history = await this.db.auditLog.findMany({ where: { orgId: actor.orgId, entity: 'client', recordId: clientId }, orderBy: { createdAt: 'desc' }, take: 50 })
    return { ...data, history }
  }
  save(actor: Actor, input: z.output<typeof form>, clientId?: string) {
    const { contacts, ...data } = input
    return this.db.$transaction(async (db) => {
      const client = clientId
        ? await db.client.update({ where: { id: clientId, orgId: actor.orgId }, data: { ...data, contacts: { deleteMany: {}, create: contacts } }, include: { contacts: true } })
        : await db.client.create({ data: { ...data, orgId: actor.orgId, contacts: { create: contacts } }, include: { contacts: true } })
      await audit(db, actor, 'client', client.id, clientId ? 'UPDATED' : 'CREATED', client.name)
      return client
    })
  }
  archive(actor: Actor, clientId: string, archived: boolean) {
    return this.db.$transaction(async (db) => {
      const client = await db.client.update({ where: { id: clientId, orgId: actor.orgId }, data: { archivedAt: archived ? new Date() : null } })
      await audit(db, actor, 'client', client.id, archived ? 'ARCHIVED' : 'RESTORED', client.name)
      return client
    })
  }
}

@ApiTags('Clientes')
@ApiCookieAuth('m3_access')
@Controller('clients')
class ClientsController {
  constructor(private readonly service: ClientsService) {}
  @Get() @Require('clients.read')
  list(@Current() actor: Actor, @QueryDto(list) filter: z.output<typeof list>) { return this.service.list(actor, filter) }
  @Get(':id') @Require('clients.read')
  detail(@Current() actor: Actor, @Param('id', new Validate(id)) clientId: string) { return this.service.detail(actor, clientId) }
  @Post() @Require('clients.write')
  create(@Current() actor: Actor, @BodyDto(form) body: z.output<typeof form>) { return this.service.save(actor, body) }
  @Put(':id') @Require('clients.write')
  update(@Current() actor: Actor, @Param('id', new Validate(id)) clientId: string, @BodyDto(form) body: z.output<typeof form>) { return this.service.save(actor, body, clientId) }
  @Patch(':id/archive') @Require('clients.write')
  archive(@Current() actor: Actor, @Param('id', new Validate(id)) clientId: string, @BodyDto(archive) body: z.output<typeof archive>) { return this.service.archive(actor, clientId, body.archived) }
}

@Module({ controllers: [ClientsController], providers: [ClientsService] })
export class ClientsModule {}
