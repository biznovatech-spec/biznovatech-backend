import { BadRequestException, ConflictException, Injectable } from '@nestjs/common'
import type { Prisma } from '@prisma/client'
import type { z } from 'zod'
import type { Actor } from '../auth/session'
import { audit } from '../audit/audit'
import { Database } from '../common/database'
import { found } from '../common/validation'
import { assignedTo, can, createProduct, peopleIn, person, productFor, productScope } from './shared'
import { hasCycle, snapshot, syncTaskMission } from './scrum'
import type { budgetForm, columnsForm, commentForm, deployForm, productForm, productStatus, qualityForm, releaseForm, roadmapForm, sprintForm, workForm } from './development.dto'

const txOptions = { isolationLevel: 'Serializable' as const }

@Injectable()
export class DevelopmentService {
  constructor(private readonly db: Database) {}

  list(actor: Actor) {
    return this.db.product.findMany({ where: productScope(actor),
      include: { owner: person, _count: { select: { tasks: true, releases: true } } }, orderBy: { updatedAt: 'desc' } })
  }

  async detail(actor: Actor, id: string) {
    return found(await this.db.product.findFirst({ where: { ...productScope(actor), id }, include: {
      owner: person, idea: { select: { id: true, name: true } }, members: { include: { user: person } }, businessModels: true,
      budgets: can(actor, 'innovation.finance') || can(actor, 'innovation.budget') ? { orderBy: { recordedOn: 'desc' } } : false,
      roadmap: { include: { assignee: person }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] },
      columns: { orderBy: { position: 'asc' } },
      tasks: { include: { assignee: person, _count: { select: { comments: true } } }, orderBy: { createdAt: 'asc' } },
      sprints: { include: { event: { select: { startAt: true } }, snapshots: { orderBy: { day: 'asc' } } }, orderBy: { startOn: 'desc' } },
      quality: { include: { assignee: person }, orderBy: { updatedAt: 'desc' } },
      releases: { include: { deployments: { include: { owner: person }, orderBy: { createdAt: 'desc' } } }, orderBy: { releaseOn: 'desc' } },
      comments: { include: { author: person }, orderBy: { createdAt: 'desc' }, take: 50 },
    } }))
  }

  save(actor: Actor, input: z.output<typeof productForm>, productId?: string) {
    return this.db.$transaction(async (db) => {
      const { memberIds, models, ...data } = input
      const old = productId ? await productFor(db, actor, productId) : null
      let row
      if (!old) row = await createProduct(db, actor, data, memberIds, models)
      else {
        const people = [...new Set([data.ownerId, ...memberIds])]
        await peopleIn(db, actor.orgId, people, false)
        const assigned = await db.developmentTask.count({ where: { productId: old.id, assigneeId: { not: null, notIn: people } } })
        if (assigned) throw new BadRequestException('Reasigna las tareas de las personas que retiras del equipo.')
        if (data.type !== 'INTERNAL' && !data.internalUse && await db.internalApplication.count({ where: { productId: old.id, status: 'ACTIVE' } })) {
          throw new ConflictException('Desactiva la aplicación interna antes de cambiar la clasificación.')
        }
        row = await db.product.update({ where: { id: old.id, orgId: actor.orgId }, data: {
          ...data, members: { deleteMany: {}, create: people.map((userId) => ({ userId })) },
          businessModels: { deleteMany: {}, create: models.map((name) => ({ name })) },
        } })
      }
      await audit(db, actor, 'innovation-product', row.id, old ? 'UPDATED' : 'CREATED', row.name)
      return row
    }, txOptions)
  }

  status(actor: Actor, id: string, status: z.output<typeof productStatus>['status']) {
    return this.db.$transaction(async (db) => {
      const product = await productFor(db, actor, id)
      if ((status === 'DEPLOYED' || status === 'MAINTENANCE') && !product.deployedOn) throw new ConflictException('Registra primero un despliegue exitoso en producción.')
      const updated = await db.product.update({ where: { id }, data: { status } })
      if (status !== 'DEPLOYED' && status !== 'MAINTENANCE') {
        await db.internalApplication.updateMany({ where: { productId: id, status: 'ACTIVE' }, data: { status: 'DISABLED' } })
      }
      await audit(db, actor, 'innovation-product', id, 'STATUS', product.name, { status })
      return updated
    }, txOptions)
  }

  columns(actor: Actor, id: string, input: z.output<typeof columnsForm>) {
    return this.db.$transaction(async (db) => {
      await productFor(db, actor, id)
      const old = await db.productColumn.findMany({ where: { productId: id }, include: { _count: { select: { tasks: true } } } })
      const ids = input.columns.flatMap((column) => column.id ? [column.id] : [])
      if (new Set(ids).size !== ids.length || ids.some((id) => !old.some((record) => record.id === id))) throw new BadRequestException('Selecciona columnas del producto.')
      for (const column of old) {
        const next = input.columns.find((item) => item.id === column.id)
        if (column._count.tasks && (!next || next.terminal !== column.terminal)) throw new ConflictException('Mueve las tareas antes de retirar una columna o cambiar su condición de cierre.')
      }
      await db.productColumn.deleteMany({ where: { productId: id, id: { notIn: ids } } })
      await Promise.all(input.columns.map(({ id: column, ...data }, position) => column
        ? db.productColumn.update({ where: { id: column, productId: id }, data: { ...data, position } })
        : db.productColumn.create({ data: { ...data, position, productId: id } })))
      await audit(db, actor, 'innovation-product', id, 'UPDATED', 'Columnas del tablero')
      return db.productColumn.findMany({ where: { productId: id }, orderBy: { position: 'asc' } })
    }, txOptions)
  }

  roadmap(actor: Actor, productId: string, data: z.output<typeof roadmapForm>, id?: string) {
    return this.db.$transaction(async (db) => {
      await productFor(db, actor, productId)
      await assignedTo(db, productId, data.assigneeId)
      const row = id ? await db.productRoadmap.update({ where: { id, productId }, data }) : await db.productRoadmap.create({ data: { ...data, productId } })
      await audit(db, actor, 'innovation-roadmap', row.id, id ? 'UPDATED' : 'CREATED', row.title, { productId })
      return row
    })
  }

  work(actor: Actor, productId: string, input: z.output<typeof workForm> | { columnId: string }, id?: string) {
    return this.db.$transaction(async (db) => {
      await productFor(db, actor, productId)
      const old = id ? found(await db.developmentTask.findFirst({ where: { id, productId } })) : null
      const nextColumn = found(await db.productColumn.findFirst({ where: { id: input.columnId, productId } }))
      if (!old && !('title' in input)) throw new BadRequestException()
      const body = 'title' in input ? input : old!
      await assignedTo(db, productId, body.assigneeId)
      if (body.sprintId) {
        const sprint = found(await db.sprint.findFirst({ where: { id: body.sprintId, productId } }))
        if (sprint.status === 'CLOSED' && (old?.sprintId !== sprint.id || old.points !== body.points || old.columnId !== nextColumn.id)) {
          throw new ConflictException('Un sprint cerrado conserva su historial. Mueve la tarea a otro sprint para replanificarla.')
        }
      }
      if (body.parentId) {
        if (body.parentId === id || body.kind === 'EPIC') throw new BadRequestException('Selecciona una épica distinta como elemento superior.')
        found(await db.developmentTask.findFirst({ where: { id: body.parentId, productId, kind: 'EPIC' }, select: { id: true } }))
      }
      if (old?.kind === 'EPIC' && body.kind !== 'EPIC' && await db.developmentTask.count({ where: { parentId: old.id } })) throw new ConflictException('Reasigna los elementos de esta épica antes de cambiar su tipo.')
      if (body.dependencies.length) {
        const related = await db.developmentTask.findMany({ where: { productId }, select: { id: true, dependencies: true } })
        const graph = new Map(related.map((item) => [item.id, item.dependencies]))
        if (body.dependencies.some((id) => !graph.has(id)) || (id && hasCycle(graph, id, body.dependencies))) throw new BadRequestException('Las dependencias deben pertenecer al producto y no formar ciclos.')
      }
      const completedAt = nextColumn.terminal ? old?.completedAt ?? new Date() : null
      const progress = nextColumn.terminal ? 100 : Math.min(body.progress, 99)
      const row = old
        ? await db.developmentTask.update({ where: { id: old.id, productId }, data: { ...('title' in input ? input : {}), columnId: nextColumn.id, completedAt, progress } })
        : await db.developmentTask.create({ data: { ...(input as z.output<typeof workForm>), completedAt, progress, productId } })
      await syncTaskMission(db, actor, row)
      if (row.assigneeId && row.assigneeId !== old?.assigneeId && row.assigneeId !== actor.id) {
        await db.notification.create({ data: { userId: row.assigneeId, text: `Nueva tarea de desarrollo: ${row.title}` } })
      }
      if (old?.sprintId && old.sprintId !== row.sprintId) await snapshot(db, old.sprintId)
      await snapshot(db, row.sprintId)
      await audit(db, actor, 'development-task', row.id, old ? 'UPDATED' : 'CREATED', row.title, { productId, columnId: row.columnId })
      return row
    }, txOptions)
  }

  sprint(actor: Actor, productId: string, input: z.output<typeof sprintForm>, id?: string) {
    return this.db.$transaction(async (db) => {
      const product = await productFor(db, actor, productId)
      const old = id ? found(await db.sprint.findFirst({ where: { id, productId } })) : null
      if (old?.status === 'CLOSED' && input.status !== 'CLOSED') throw new ConflictException('Un sprint cerrado conserva su historial.')
      if (input.status === 'ACTIVE' && await db.sprint.count({ where: { productId, status: 'ACTIVE', ...(old ? { id: { not: old.id } } : {}) } })) {
        throw new ConflictException('Cierra el sprint activo antes de iniciar otro.')
      }
      const { reviewAt, ...data } = input
      let eventId = old?.eventId ?? null
      if (reviewAt) {
        eventId = await this.calendarEntry(db, actor, product, `Sprint Review · ${input.name}`, new Date(reviewAt), 'MEETING', eventId)
      } else if (eventId) {
        await db.calendarEvent.delete({ where: { id: eventId, orgId: actor.orgId } })
        eventId = null
      }
      if (old && old.status !== 'CLOSED' && input.status === 'CLOSED') await snapshot(db, old.id)
      const completedPoints = input.status === 'CLOSED'
        ? old?.completedPoints ?? (old ? (await db.developmentTask.aggregate({ where: { sprintId: old.id, completedAt: { not: null } }, _sum: { points: true } }))._sum.points ?? 0 : 0)
        : null
      const row = old
        ? await db.sprint.update({ where: { id: old.id, productId }, data: { ...data, eventId, completedPoints } })
        : await db.sprint.create({ data: { ...data, productId, eventId, completedPoints } })
      await snapshot(db, row.id)
      await audit(db, actor, 'innovation-sprint', row.id, old ? 'UPDATED' : 'CREATED', row.name, { productId, status: row.status })
      return row
    }, txOptions)
  }

  quality(actor: Actor, productId: string, data: z.output<typeof qualityForm>, id?: string) {
    return this.db.$transaction(async (db) => {
      await productFor(db, actor, productId)
      await assignedTo(db, productId, data.assigneeId)
      const row = id ? await db.qualityRecord.update({ where: { id, productId }, data }) : await db.qualityRecord.create({ data: { ...data, productId } })
      await audit(db, actor, 'innovation-quality', row.id, id ? 'UPDATED' : 'CREATED', row.title, { productId })
      return row
    })
  }

  budget(actor: Actor, productId: string, data: z.output<typeof budgetForm>, id?: string) {
    return this.db.$transaction(async (db) => {
      await productFor(db, actor, productId)
      const row = id ? await db.productBudget.update({ where: { id, productId }, data }) : await db.productBudget.create({ data: { ...data, productId } })
      await audit(db, actor, 'innovation-budget', row.id, id ? 'UPDATED' : 'CREATED', row.category, { productId })
      return row
    })
  }

  release(actor: Actor, productId: string, data: z.output<typeof releaseForm>, id?: string) {
    return this.db.$transaction(async (db) => {
      await productFor(db, actor, productId)
      const row = id ? await db.release.update({ where: { id, productId }, data }) : await db.release.create({ data: { ...data, productId } })
      await audit(db, actor, 'innovation-release', row.id, id ? 'UPDATED' : 'CREATED', row.version, { productId })
      return row
    })
  }

  private async calendarEntry(db: Prisma.TransactionClient, actor: Actor, product: { id: string; name: string }, title: string, startAt: Date, type: 'MEETING' | 'DELIVERY', existing: string | null) {
    const members = await db.productMember.findMany({ where: { productId: product.id, user: { active: true } }, select: { userId: true } })
    const data = { title, description: product.name, startAt, endAt: new Date(+startAt + 3600000), type }
    const create = members.map(({ userId }) => ({ userId }))
    const event = existing
      ? await db.calendarEvent.update({ where: { id: existing, orgId: actor.orgId }, data: { ...data, participants: { deleteMany: {}, create } } })
      : await db.calendarEvent.create({ data: { ...data, orgId: actor.orgId, ownerId: actor.id, participants: { create } } })
    return event.id
  }

  deploy(actor: Actor, productId: string, releaseId: string, data: z.output<typeof deployForm>, id?: string) {
    return this.db.$transaction(async (db) => {
      const product = await productFor(db, actor, productId)
      await assignedTo(db, productId, data.ownerId)
      const release = found(await db.release.findFirst({ where: { id: releaseId, productId } }))
      const old = id ? found(await db.deployment.findFirst({ where: { id, releaseId } })) : null
      if (old && old.status !== 'PLANNED' && old.status !== data.status && data.status !== 'ROLLED_BACK') throw new ConflictException('Registra un nuevo intento para conservar el historial.')
      if (data.environment === 'PRODUCTION' && data.status === 'SUCCESS') {
        if (await db.qualityRecord.count({ where: { productId, kind: 'CHECK', status: { notIn: ['PASSED', 'RESOLVED'] } } })) {
          throw new ConflictException('Completa el checklist previo al despliegue.')
        }
      }
      const eventId = await this.calendarEntry(db, actor, product, `Despliegue · ${release.version}`, new Date(+data.deployedOn + 14 * 3600000), 'DELIVERY', old?.eventId ?? null)
      const row = old
        ? await db.deployment.update({ where: { id: old.id, releaseId }, data: { ...data, eventId } })
        : await db.deployment.create({ data: { ...data, releaseId, eventId } })
      const latest = await db.deployment.findFirst({ where: { release: { productId }, environment: 'PRODUCTION', status: { in: ['SUCCESS', 'ROLLED_BACK'] } },
        orderBy: [{ deployedOn: 'desc' }, { createdAt: 'desc' }] })
      if (latest?.status === 'SUCCESS') {
        await db.product.update({ where: { id: productId }, data: { deployedOn: product.deployedOn ?? latest.deployedOn, url: latest.productionUrl,
          ...(latest.id === row.id && !['DEPLOYED', 'MAINTENANCE'].includes(product.status) ? { status: 'DEPLOYED' } : {}) } })
      } else if (latest?.status === 'ROLLED_BACK') {
        await db.product.update({ where: { id: productId }, data: { status: 'TESTING', deployedOn: null, url: null } })
        await db.internalApplication.updateMany({ where: { productId, status: 'ACTIVE' }, data: { status: 'DISABLED' } })
      }
      await audit(db, actor, 'innovation-deployment', row.id, old ? 'UPDATED' : 'CREATED', release.version, { productId, status: row.status, environment: row.environment })
      return row
    }, txOptions)
  }

  async comments(actor: Actor, productId: string, taskId: string) {
    await productFor(this.db, actor, productId)
    found(await this.db.developmentTask.findFirst({ where: { id: taskId, productId } }))
    return this.db.innovationComment.findMany({ where: { taskId }, include: { author: person }, orderBy: { createdAt: 'desc' }, take: 100 })
  }

  comment(actor: Actor, productId: string, body: z.output<typeof commentForm>) {
    return this.db.$transaction(async (db: Prisma.TransactionClient) => {
      await productFor(db, actor, productId)
      if (body.taskId) found(await db.developmentTask.findFirst({ where: { id: body.taskId, productId } }))
      return db.innovationComment.create({ data: { ...(body.taskId ? { taskId: body.taskId } : { productId }), authorId: actor.id, body: body.body }, include: { author: person } })
    })
  }
}
