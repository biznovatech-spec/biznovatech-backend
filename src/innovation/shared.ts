import { BadRequestException, ForbiddenException } from '@nestjs/common'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import type { Actor } from '../auth/session'
import { date, found, id, text } from '../common/validation'

export const person = { select: { id: true, name: true } } as const
export const optionalDay = date.nullable().default(null)
export const ids = z.array(id).max(100).default([]).transform((values) => [...new Set(values)])
export const words = z.array(text(120)).max(40).default([]).transform((values) => [...new Set(values)])
export const httpUrl = z.url({ protocol: /^https?$/ }).max(1000).refine((url) => {
  const parsed = new URL(url)
  return !parsed.username && !parsed.password
}, 'Usa una URL HTTP o HTTPS sin credenciales.')
export const optionalUrl = httpUrl.nullable().default(null)
export const can = (actor: Actor, permission: string) => actor.permissions.includes(permission)
export const leadership = (actor: Actor) => actor.roleKey === 'PARTNER' || can(actor, 'innovation.approve')

export function demand(actor: Actor, permission: string) {
  if (!can(actor, permission)) throw new ForbiddenException('Tu rol no tiene acceso a esta operación.')
}

export function ideaScope(actor: Actor): Prisma.InnovationIdeaWhereInput {
  return { orgId: actor.orgId, OR: [{ status: { not: 'DRAFT' } }, { authors: { some: { userId: actor.id } } }] }
}

export function productScope(actor: Actor): Prisma.ProductWhereInput {
  return { orgId: actor.orgId, ...(leadership(actor) ? {} : { OR: [{ ownerId: actor.id }, { members: { some: { userId: actor.id } } }] }) }
}

export async function productFor(db: Prisma.TransactionClient, actor: Actor, id: string) {
  return found(await db.product.findFirst({ where: { ...productScope(actor), id } }))
}

export async function peopleIn(db: Prisma.TransactionClient, orgId: string, people: string[], active = true) {
  if (await db.user.count({ where: { orgId, id: { in: people }, ...(active ? { active: true } : {}) } }) !== people.length) {
    throw new BadRequestException('Hay integrantes que no están disponibles en esta organización.')
  }
}

export async function assignedTo(db: Prisma.TransactionClient, productId: string, userId: string | null) {
  if (!userId) return
  if (!await db.productMember.findFirst({ where: { productId, userId, user: { active: true } } })) {
    throw new BadRequestException('El responsable debe pertenecer al equipo del producto.')
  }
}

const stages = ['Investigación', 'Validación', 'Diseño UI/UX', 'Desarrollo del MVP', 'Desarrollo funcional', 'Pruebas', 'Beta', 'Despliegue', 'Mantenimiento']
const columns = ['Backlog', 'Por hacer', 'En desarrollo', 'En revisión', 'En pruebas', 'Completado']

export async function createProduct(db: Prisma.TransactionClient, actor: Actor, input: Omit<Prisma.ProductUncheckedCreateInput, 'orgId'>, memberIds: string[], models: string[]) {
  const team = [...new Set([...memberIds, input.ownerId])]
  await peopleIn(db, actor.orgId, team)
  return db.product.create({ data: {
    ...input, orgId: actor.orgId,
    members: { create: team.map((userId) => ({ userId })) },
    businessModels: { create: models.map((name) => ({ name })) },
    roadmap: { create: stages.map((title, position) => ({ title, position })) },
    columns: { create: columns.map((title, position) => ({ title, position, terminal: position === columns.length - 1 })) },
  } })
}
