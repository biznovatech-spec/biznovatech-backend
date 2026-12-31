import { BadRequestException, Controller, Get, Injectable, Module, Param, Patch, Post, Put } from '@nestjs/common'
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import { ProjectStatus, ProjectType, TaskStatus, type Prisma } from '@prisma/client'
import { z } from 'zod'
import { Current, Require, type Actor } from '../auth/session'
import { audit } from '../audit/audit'
import { Database } from '../common/database'
import { BodyDto, amount, currency, date, found, id, notes, optionalId, text, Validate } from '../common/validation'

const form = z.strictObject({
  clientId: id, name: text(), description: notes, scope: notes, type: z.enum(ProjectType),
  status: z.enum(ProjectStatus).default('PLANNED'), budget: amount.default('0'), currency, startOn: date, endOn: date,
  progress: z.number().int().min(0).max(100).default(0),
  memberIds: z.array(id).max(100).default([]).transform((ids) => [...new Set(ids)]), leadId: optionalId,
}).refine((row) => row.endOn >= row.startOn, { path: ['endOn'], message: 'El fin debe ser posterior al inicio.' })
const task = z.strictObject({ title: text(), description: notes, assigneeId: optionalId, dueOn: date.nullable().default(null), status: z.enum(TaskStatus).default('TODO') })
const taskState = z.strictObject({ status: z.enum(TaskStatus) })
const deliverable = z.strictObject({ title: text(), description: notes, dueOn: date, delivered: z.boolean().default(false) })
const person = { select: { id: true, name: true } }
const related = {
  client: { select: { id: true, name: true } },
  members: { include: { user: person } },
  _count: { select: { tasks: true, deliverables: true } },
}

export const projectScope = (actor: Actor): Prisma.ProjectWhereInput => ({
  orgId: actor.orgId,
  ...(actor.roleKey === 'MEMBER' && !actor.permissions.includes('projects.write') ? { members: { some: { userId: actor.id } } } : {}),
})

@Injectable()
class ProjectsService {
  constructor(private readonly db: Database) {}
  list(actor: Actor) {
    return this.db.project.findMany({ where: projectScope(actor), include: related, orderBy: { updatedAt: 'desc' } })
  }
  async detail(actor: Actor, projectId: string) {
    return found(await this.db.project.findFirst({
      where: { ...projectScope(actor), id: projectId }, include: {
        ...related, tasks: { include: { assignee: person }, orderBy: { createdAt: 'asc' } },
        deliverables: { orderBy: { dueOn: 'asc' } },
        documents: actor.permissions.includes('documents.read') ? { select: { id: true, title: true, kind: true, filename: true } } : undefined,
      },
    }))
  }

  save(actor: Actor, input: z.output<typeof form>, projectId?: string) {
    const { memberIds, leadId, ...body } = input
    const users = [...new Set([...memberIds, ...(leadId ? [leadId] : [])])]
    return this.db.$transaction(async (db) => {
      const old = projectId ? found(await db.project.findFirst({ where: { ...projectScope(actor), id: projectId } })) : null
      found(await db.client.findFirst({ where: { id: body.clientId, orgId: actor.orgId, ...(old?.clientId === body.clientId ? {} : { archivedAt: null }) }, select: { id: true } }))
      const count = await db.user.count({ where: { id: { in: users }, orgId: actor.orgId } })
      if (count !== users.length) throw new BadRequestException('Hay miembros que no pertenecen al equipo.')
      const members = users.map((userId) => ({ userId, lead: leadId === userId }))
      if (old) {
        const assigned = await db.projectTask.findFirst({ where: { projectId: old.id, assigneeId: { not: null, notIn: users } }, select: { id: true } })
        if (assigned) throw new BadRequestException('Reasigna las tareas de los miembros que quieres retirar.')
      }
      const row = old
        ? await db.project.update({ where: { id: old.id, orgId: actor.orgId }, data: { ...body, members: { deleteMany: {}, create: members } }, include: related })
        : await db.project.create({ data: { ...body, orgId: actor.orgId, members: { create: members } }, include: related })
      await audit(db, actor, 'project', row.id, old ? 'UPDATED' : 'CREATED', row.name)
      return row
    })
  }

  saveTask(actor: Actor, projectId: string, body: z.output<typeof task>, taskId?: string) {
    return this.db.$transaction(async (db) => {
      found(await db.project.findFirst({ where: { ...projectScope(actor), id: projectId }, select: { id: true } }))
      if (body.assigneeId) found(await db.projectMember.findUnique({ where: { projectId_userId: { projectId, userId: body.assigneeId } } }))
      const row = taskId
        ? await db.projectTask.update({ where: { id: taskId, projectId }, data: body })
        : await db.projectTask.create({ data: { ...body, projectId } })
      await audit(db, actor, 'task', row.id, taskId ? 'UPDATED' : 'CREATED', row.title, { projectId })
      return row
    })
  }

  taskStatus(actor: Actor, projectId: string, taskId: string, status: TaskStatus) {
    return this.db.$transaction(async (db) => {
      found(await db.project.findFirst({ where: { ...projectScope(actor), id: projectId }, select: { id: true } }))
      const row = await db.projectTask.update({ where: { id: taskId, projectId }, data: { status } })
      await audit(db, actor, 'task', row.id, 'STATUS', row.title, { projectId, status })
      return row
    })
  }

  saveDeliverable(actor: Actor, projectId: string, input: z.output<typeof deliverable>, deliverableId?: string) {
    return this.db.$transaction(async (db) => {
      found(await db.project.findFirst({ where: { ...projectScope(actor), id: projectId }, select: { id: true } }))
      const { delivered, ...fields } = input
      const current = deliverableId ? found(await db.deliverable.findFirst({ where: { id: deliverableId, projectId } })) : null
      const data = { ...fields, deliveredAt: delivered ? current?.deliveredAt ?? new Date() : null }
      const row = current
        ? await db.deliverable.update({ where: { id: current.id, projectId }, data })
        : await db.deliverable.create({ data: { ...data, projectId } })
      await audit(db, actor, 'deliverable', row.id, current ? 'UPDATED' : 'CREATED', row.title, { projectId })
      return row
    })
  }
}

@ApiTags('Proyectos')
@ApiCookieAuth('m3_access')
@Controller('projects')
class ProjectsController {
  constructor(private readonly service: ProjectsService) {}
  @Get() @Require('projects.read')
  list(@Current() actor: Actor) { return this.service.list(actor) }
  @Get(':id') @Require('projects.read')
  detail(@Current() actor: Actor, @Param('id', new Validate(id)) projectId: string) { return this.service.detail(actor, projectId) }
  @Post() @Require('projects.write')
  add(@Current() actor: Actor, @BodyDto(form) body: z.output<typeof form>) { return this.service.save(actor, body) }
  @Put(':id') @Require('projects.write')
  edit(@Current() actor: Actor, @Param('id', new Validate(id)) projectId: string, @BodyDto(form) body: z.output<typeof form>) { return this.service.save(actor, body, projectId) }
  @Post(':id/tasks') @Require('projects.write')
  task(@Current() actor: Actor, @Param('id', new Validate(id)) projectId: string, @BodyDto(task) body: z.output<typeof task>) { return this.service.saveTask(actor, projectId, body) }
  @Put(':id/tasks/:task') @Require('projects.write')
  editTask(@Current() actor: Actor, @Param('id', new Validate(id)) projectId: string, @Param('task', new Validate(id)) taskId: string, @BodyDto(task) body: z.output<typeof task>) { return this.service.saveTask(actor, projectId, body, taskId) }
  @Patch(':id/tasks/:task/status') @Require('projects.write')
  moveTask(@Current() actor: Actor, @Param('id', new Validate(id)) projectId: string, @Param('task', new Validate(id)) taskId: string, @BodyDto(taskState) body: z.output<typeof taskState>) { return this.service.taskStatus(actor, projectId, taskId, body.status) }
  @Post(':id/deliverables') @Require('projects.write')
  deliverable(@Current() actor: Actor, @Param('id', new Validate(id)) projectId: string, @BodyDto(deliverable) body: z.output<typeof deliverable>) { return this.service.saveDeliverable(actor, projectId, body) }
  @Put(':id/deliverables/:item') @Require('projects.write')
  editDeliverable(@Current() actor: Actor, @Param('id', new Validate(id)) projectId: string, @Param('item', new Validate(id)) item: string, @BodyDto(deliverable) body: z.output<typeof deliverable>) { return this.service.saveDeliverable(actor, projectId, body, item) }
}

@Module({ controllers: [ProjectsController], providers: [ProjectsService] })
export class ProjectsModule {}
