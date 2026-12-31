import 'dotenv/config'
import { PrismaClient } from '@prisma/client'
import { DateTime } from 'luxon'
import { hashPassword } from '../src/auth/password'
import { permissions, roleDefaults } from '../src/roles/permissions'

const db = new PrismaClient()
const samples = [
  { name: 'Álvaro', email: 'alvaro@biznovatech.com', password: 'M3Demo-Alvaro', title: 'Dirección de proyectos', missions: ['Revisar avances del sprint', 'Validar propuesta de practicantes', 'Preparar comité de proyectos'] },
  { name: 'Camila', email: 'camila@biznovatech.com', password: 'M3Demo-Camila', title: 'Diseño y operaciones', missions: ['Revisar entregables de diseño', 'Coordinar mentorías del equipo', 'Preparar reunión con el cliente'] },
  { name: 'Diego', email: 'diego@biznovatech.com', password: 'M3Demo-Diego', title: 'Arquitectura de software', missions: ['Actualizar hitos del proyecto', 'Revisar decisiones de arquitectura', 'Planificar el próximo piloto'] },
]

async function seed() {
  if (process.env.SEED_DEMO !== 'true') return
  if (process.env.NODE_ENV === 'production') throw new Error('La siembra de demostración requiere un entorno local.')
  const now = DateTime.now().setZone('America/Lima')
  const day = (offset: number) => new Date(now.plus({ days: offset }).toISODate()!)
  const org = await db.organization.upsert({
    where: { slug: 'm3-biznovatech' }, update: {}, create: { slug: 'm3-biznovatech', name: 'M3 Biznovatech' },
  })
  await db.permission.createMany({ data: permissions.map((key) => ({ key })), skipDuplicates: true })
  for (const template of roleDefaults) {
    const role = await db.role.upsert({
      where: { orgId_key: { orgId: org.id, key: template.key } }, update: {},
      create: { orgId: org.id, key: template.key, name: template.name, permissions: {
        create: template.permissions.map((permissionKey) => ({ permissionKey })),
      } },
    })
    if (template.key !== 'PARTNER') continue
    for (const [index, sample] of samples.entries()) {
      const existing = await db.user.findUnique({ where: { email: sample.email } })
      if (existing) continue
      const { name, email, password, title, missions } = sample
      await db.user.create({ data: {
        orgId: org.id, roleId: role.id, name, email, title, passwordHash: await hashPassword(password),
        missions: { create: missions.map((title, i) => ({
          orgId: org.id, title, dueOn: day(0), priority: i === 1 ? 'HIGH' : 'NORMAL',
          completedAt: index === 0 && i === 0 ? new Date() : null,
        })) },
      } })
    }
  }
  const actor = await db.user.findFirstOrThrow({ where: { orgId: org.id, email: samples[0].email } })
  const client = await db.client.upsert({
    where: { orgId_taxId: { orgId: org.id, taxId: '20000000001' } }, update: {},
    create: { orgId: org.id, taxId: '20000000001', name: 'Cliente de demostración', type: 'COMPANY', notes: 'Datos ficticios de desarrollo.' },
  })
  const project = await db.project.upsert({
    where: { id: 'd1000000-0000-4000-8000-000000000001' }, update: {},
    create: {
      id: 'd1000000-0000-4000-8000-000000000001', orgId: org.id, clientId: client.id, name: 'Portal de operaciones',
      description: 'Proyecto de demostración.', scope: 'Prototipo navegable y revisión interna.', type: 'INTERNAL',
      status: 'ACTIVE', budget: 9600, startOn: day(-4), endOn: day(19), progress: 35,
      members: { create: { userId: actor.id, lead: true } },
      tasks: { create: [{ title: 'Revisar requisitos', status: 'DONE', dueOn: day(0) }, { title: 'Preparar prototipo', status: 'DOING', assigneeId: actor.id, dueOn: day(3) }] },
      deliverables: { create: { title: 'Demostración navegable', dueOn: day(7) } },
    },
  })
  const sales = await db.financialCategory.upsert({
    where: { orgId_kind_name: { orgId: org.id, kind: 'INCOME', name: 'Servicios' } }, update: {},
    create: { orgId: org.id, kind: 'INCOME', name: 'Servicios' },
  })
  await db.financialCategory.upsert({
    where: { orgId_kind_name: { orgId: org.id, kind: 'EXPENSE', name: 'Operaciones' } }, update: {},
    create: { orgId: org.id, kind: 'EXPENSE', name: 'Operaciones' },
  })
  await db.income.upsert({
    where: { id: 'd1000000-0000-4000-8000-000000000002' }, update: {},
    create: { id: 'd1000000-0000-4000-8000-000000000002', orgId: org.id, projectId: project.id, categoryId: sales.id,
      description: 'Adelanto de demostración', amount: 1800, bookedOn: day(0), dueOn: day(9) },
  })
  const meeting = now.plus({ days: 1 }).set({ hour: 10, minute: 0, second: 0, millisecond: 0 })
  await db.calendarEvent.upsert({
    where: { id: 'd1000000-0000-4000-8000-000000000003' }, update: {},
    create: { id: 'd1000000-0000-4000-8000-000000000003', orgId: org.id, ownerId: actor.id,
      title: 'Revisión semanal', type: 'MEETING', shared: true, startAt: meeting.toJSDate(), endAt: meeting.plus({ hours: 1 }).toJSDate(),
      recurrence: 'WEEKLY', repeatsUntil: day(35) },
  })
  console.log('Datos de demostración disponibles.')
}

void seed().catch((error) => { console.error(error); process.exitCode = 1 }).finally(() => db.$disconnect())
