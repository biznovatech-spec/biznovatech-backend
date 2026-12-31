import type { Prisma } from '@prisma/client'
import { permissions, roleDefaults } from '../src/roles/permissions'

export async function ensureOrganization(db: Prisma.TransactionClient) {
  const org = await db.organization.upsert({
    where: { slug: 'm3-biznovatech' }, update: {}, create: { slug: 'm3-biznovatech', name: 'M3 Biznovatech' },
  })
  await db.permission.createMany({ data: permissions.map((key) => ({ key })), skipDuplicates: true })
  for (const template of roleDefaults) {
    await db.role.upsert({
      where: { orgId_key: { orgId: org.id, key: template.key } }, update: {},
      create: { orgId: org.id, key: template.key, name: template.name, permissions: {
        create: template.permissions.map((permissionKey) => ({ permissionKey })),
      } },
    })
  }
  const partner = await db.role.findUniqueOrThrow({ where: { orgId_key: { orgId: org.id, key: 'PARTNER' } } })
  return { org, partner }
}
