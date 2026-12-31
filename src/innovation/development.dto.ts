import { BacklogKind, DeploymentEnvironment, DeploymentStatus, Priority, ProductStatus, ProductType, QualityKind, QualityStatus, SprintStatus } from '@prisma/client'
import { z } from 'zod'
import { amount, currency, date, id, notes, optionalId, text } from '../common/validation'
import { httpUrl, ids, optionalDay, optionalUrl, words } from './shared'

export const productForm = z.strictObject({
  name: text(), description: text(4000), logoUrl: optionalUrl, objectives: notes, scope: notes, audience: notes,
  ownerId: id, memberIds: ids, type: z.enum(ProductType), internalUse: z.boolean().default(false),
  startOn: date, launchOn: date, technology: words, repositories: z.array(httpUrl).max(25).default([]), models: words,
}).refine((row) => row.launchOn >= row.startOn, 'El lanzamiento debe ser posterior al inicio.')
export const productStatus = z.strictObject({ status: z.enum(ProductStatus) })
export const columnsForm = z.strictObject({ columns: z.array(z.strictObject({ id: optionalId, title: text(60), terminal: z.boolean() })).min(2).max(20) })
  .refine(({ columns }) => columns.filter((column) => column.terminal).length === 1 && new Set(columns.map((column) => column.title.toLowerCase())).size === columns.length,
    'Usa nombres únicos y una columna de cierre.')
export const roadmapForm = z.strictObject({
  title: text(), milestone: notes, startOn: optionalDay, endOn: optionalDay, assigneeId: optionalId,
  position: z.number().int().min(0).max(999), done: z.boolean().default(false),
}).refine((row) => !row.startOn || !row.endOn || row.endOn >= row.startOn, 'El fin debe ser posterior al inicio.')
export const workForm = z.strictObject({
  title: text(), description: notes, acceptance: notes, kind: z.enum(BacklogKind), priority: z.enum(Priority),
  points: z.number().int().min(0).max(1000), progress: z.number().int().min(0).max(100),
  columnId: id, sprintId: optionalId, parentId: optionalId, assigneeId: optionalId, dependencies: ids, tags: words, dueOn: optionalDay,
})
export const moveForm = z.strictObject({ columnId: id })
export const sprintForm = z.strictObject({
  name: text(), goal: text(3000), startOn: date, endOn: date, capacity: z.number().int().min(0).max(10000),
  status: z.enum(SprintStatus), review: notes, retrospective: notes, reviewAt: z.iso.datetime({ offset: true }).nullable().default(null),
}).refine((row) => row.endOn >= row.startOn, 'El fin debe ser posterior al inicio.')
export const qualityForm = z.strictObject({
  kind: z.enum(QualityKind), status: z.enum(QualityStatus), severity: z.enum(Priority), title: text(),
  description: notes, evidence: notes, assigneeId: optionalId, dueOn: optionalDay,
})
export const budgetForm = z.strictObject({ category: text(70), amount, currency, recordedOn: date, actual: z.boolean().default(false), notes })
export const releaseForm = z.strictObject({
  version: z.string().max(70).regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[\w-]+(?:\.[\w-]+)*)?(?:\+[\w-]+(?:\.[\w-]+)*)?$/, 'Usa una versión como 1.0.0 o 1.0.0-beta.1.'),
  releaseOn: date, changes: text(5000),
})
export const deployForm = z.strictObject({
  ownerId: id, environment: z.enum(DeploymentEnvironment), status: z.enum(DeploymentStatus),
  deployedOn: date, productionUrl: optionalUrl, testUrl: optionalUrl, notes,
}).refine((data) => data.status !== 'SUCCESS' || data.environment !== 'PRODUCTION' || Boolean(data.productionUrl), 'Indica la URL de producción.')
export const commentForm = z.strictObject({ body: text(3000), taskId: optionalId })
