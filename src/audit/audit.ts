import type { Prisma } from '@prisma/client'
import type { Actor } from '../auth/session'

export function audit(db: Prisma.TransactionClient, actor: Actor, entity: string, recordId: string, action: string, label: string, changes?: Prisma.InputJsonValue) {
  return db.auditLog.create({ data: { orgId: actor.orgId, actorId: actor.id, entity, recordId, action, label, changes } })
}
