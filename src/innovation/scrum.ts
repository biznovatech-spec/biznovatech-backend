import type { Prisma } from '@prisma/client'
import type { Actor } from '../auth/session'
import { audit } from '../audit/audit'
import { today } from '../common/validation'

export function hasCycle(graph: Map<string, string[]>, from: string, dependencies: string[]) {
  const pending = [...dependencies]
  const seen = new Set<string>()
  while (pending.length) {
    const id = pending.pop()!
    if (id === from) return true
    if (seen.has(id)) continue
    seen.add(id)
    pending.push(...(graph.get(id) ?? []))
  }
  return false
}

export async function snapshot(db: Prisma.TransactionClient, sprintId: string | null) {
  if (!sprintId) return
  const sprint = await db.sprint.findUnique({ where: { id: sprintId }, select: { status: true } })
  if (sprint?.status !== 'ACTIVE') return
  const groups = await db.developmentTask.groupBy({ where: { sprintId }, by: ['completedAt'], _sum: { points: true } })
  const total = groups.reduce((sum, group) => sum + (group._sum.points ?? 0), 0)
  const remaining = groups.find((item) => !item.completedAt)?._sum.points ?? 0
  const day = new Date(today())
  await db.sprintSnapshot.upsert({ where: { sprintId_day: { sprintId, day } }, create: { sprintId, day, total, remaining }, update: { total, remaining } })
}

export async function syncTaskMission(db: Prisma.TransactionClient, actor: Actor, task: {
  id: string; title: string; description: string; assigneeId: string | null; dueOn: Date | null; missionId: string | null
  completedAt: Date | null; priority: Prisma.MissionUncheckedCreateInput['priority']
}) {
  if (!task.assigneeId || !task.dueOn) {
    if (task.missionId) {
      await db.developmentTask.update({ where: { id: task.id }, data: { missionId: null } })
      await db.mission.update({ where: { id: task.missionId, orgId: actor.orgId }, data: { completedAt: new Date() } })
      await audit(db, actor, 'mission', task.missionId, 'UPDATED', task.title, { taskId: task.id, source: 'innovation' })
    }
    return
  }
  const data = { title: task.title, description: task.description, dueOn: task.dueOn, assigneeId: task.assigneeId,
    priority: task.priority, completedAt: task.completedAt }
  if (task.missionId) await db.mission.update({ where: { id: task.missionId, orgId: actor.orgId }, data })
  else {
    const mission = await db.mission.create({ data: { ...data, orgId: actor.orgId } })
    await db.developmentTask.update({ where: { id: task.id }, data: { missionId: mission.id } })
    await audit(db, actor, 'mission', mission.id, 'CREATED', task.title, { taskId: task.id, source: 'innovation' })
  }
}
