import 'dotenv/config'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { PrismaClient } from '@prisma/client'
import { hashPassword } from '../src/auth/password'
import { today } from '../src/common/validation'
import { roleDefaults } from '../src/roles/permissions'

const db = new PrismaClient()
const base = process.env.API_TEST_URL ?? 'http://127.0.0.1:3001/api'
const password = 'M3-Test-Integration-2026'
const jar = () => new Map<string, string>()

async function request(path: string, expected = 200, method = 'GET', data?: unknown, cookies = jar(), extra: Record<string, string> = {}) {
  const headers = new Headers({ 'X-M3-Request': '1', ...extra })
  if (cookies.size) headers.set('Cookie', [...cookies].map(([key, value]) => `${key}=${value}`).join('; '))
  if (data && !(data instanceof FormData)) headers.set('Content-Type', 'application/json')
  const res = await fetch(base + path, { method, headers, ...(data ? { body: data instanceof FormData ? data : JSON.stringify(data) } : {}) })
  assert.equal(res.status, expected, `${method} ${path}: ${res.status === expected ? '' : await res.clone().text()}`)
  for (const cookie of res.headers.getSetCookie()) {
    const [pair] = cookie.split(';')
    const split = pair.indexOf('=')
    const value = pair.slice(split + 1)
    if (value) cookies.set(pair.slice(0, split), value)
    else cookies.delete(pair.slice(0, split))
  }
  return res
}

test('API, permisos y flujos comerciales con PostgreSQL', async (t) => {
  assert.notEqual(process.env.NODE_ENV, 'production', 'Usa una base de desarrollo para esta prueba.')
  let ready = false
  for (let attempt = 0; attempt < 90; attempt++) {
    ready = await fetch(base + '/health', { signal: AbortSignal.timeout(1000) }).then((res) => res.ok).catch(() => false)
    if (ready) break
    await wait(500)
  }
  assert.ok(ready, 'La API de pruebas no respondió en /health.')
  const slug = `integration-${randomUUID()}`
  const org = await db.organization.create({ data: { slug, name: 'Prueba aislada de integración' } })
  const outsider = await db.organization.create({ data: { slug: slug + '-other', name: 'Otra organización de prueba' } })
  const orgId = org.id
  t.after(async () => {
    const files = await db.document.findMany({ where: { orgId }, select: { storageKey: true } })
    await db.$transaction([
      db.innovationComment.deleteMany({ where: { OR: [{ idea: { orgId } }, { product: { orgId } }, { task: { product: { orgId } } }] } }),
      db.innovationResource.deleteMany({ where: { OR: [{ idea: { orgId } }, { product: { orgId } }] } }),
      db.cityBuilding.deleteMany({ where: { orgId } }), db.internalApplication.deleteMany({ where: { orgId } }),
      db.developmentTask.deleteMany({ where: { product: { orgId } } }),
      db.product.deleteMany({ where: { orgId } }),
      db.innovationIdea.deleteMany({ where: { orgId } }), db.innovationSettings.deleteMany({ where: { orgId } }),
      db.auditLog.deleteMany({ where: { orgId } }), db.notification.deleteMany({ where: { user: { orgId } } }),
      db.session.deleteMany({ where: { user: { orgId } } }), db.document.deleteMany({ where: { orgId } }), db.calendarEvent.deleteMany({ where: { orgId } }),
      db.mission.deleteMany({ where: { orgId } }), db.quotation.deleteMany({ where: { orgId } }), db.income.deleteMany({ where: { orgId } }),
      db.expense.deleteMany({ where: { orgId } }), db.project.deleteMany({ where: { orgId } }), db.client.deleteMany({ where: { orgId: { in: [orgId, outsider.id] } } }),
      db.financialCategory.deleteMany({ where: { orgId } }), db.externalApplication.deleteMany({ where: { orgId } }), db.user.deleteMany({ where: { orgId } }),
      db.role.deleteMany({ where: { orgId } }), db.organization.deleteMany({ where: { id: { in: [orgId, outsider.id] } } }),
    ])
    for (const { storageKey } of files) {
      assert.match(storageKey, /^[a-f0-9-]{36}$/)
      await rm(resolve(process.env.UPLOAD_DIR ?? './storage', storageKey), { force: true })
    }
    await db.$disconnect()
  })

  async function role(key: string) {
    const template = roleDefaults.find((row) => row.key === key)!
    return db.role.create({ data: { orgId, key, name: template.name, permissions: {
      create: template.permissions.map((permissionKey) => ({ permission: { connectOrCreate: { where: { key: permissionKey }, create: { key: permissionKey } } } })),
    } } })
  }
  const ownerRole = await role('PARTNER')
  const memberRole = await role('MEMBER')
  const owner = await db.user.create({ data: { orgId, roleId: ownerRole.id, name: 'Socio de prueba', email: `${slug}@example.com`, passwordHash: await hashPassword(password) } })
  const foreignClient = await db.client.create({ data: { orgId: outsider.id, name: 'Cliente ajeno', type: 'PERSON', taxId: '12345678' } })
  const day = today()
  const session = jar()
  await request('/missions', 401)
  await request('/auth/login', 403, 'POST', { email: owner.email, password }, session, { Origin: 'https://example.invalid' })
  const signed = await request('/auth/login', 200, 'POST', { email: owner.email, password, remember: true }, session)
  assert.equal((await signed.json()).id, owner.id)
  assert.ok(signed.headers.getSetCookie().every((item) => item.includes('HttpOnly') && item.includes('SameSite=Lax')))
  const originalRefresh = session.get('m3_refresh')
  await request('/auth/refresh', 200, 'POST', undefined, session)
  assert.notEqual(session.get('m3_refresh'), originalRefresh)
  await request(`/clients/${foreignClient.id}`, 404, 'GET', undefined, session)

  const collaborator = await (await request('/team', 201, 'POST', { name: 'Colaboradora', email: `${slug}-member@example.com`, roleId: memberRole.id, password }, session)).json()
  const login = jar()
  await request('/auth/login', 200, 'POST', { email: collaborator.email, password }, login)
  await request('/finances?from=' + day + '&to=' + day, 403, 'GET', undefined, login)
  const mission = await (await request('/missions', 201, 'POST', { title: 'Revisión', dueOn: day, assigneeId: collaborator.id, priority: 'HIGH' }, session)).json()
  assert.equal((await (await request('/missions/today', 200, 'GET', undefined, login)).json())[0].id, mission.id)
  await request(`/missions/${mission.id}/completion`, 200, 'PATCH', { completed: true }, login)
  assert.ok((await db.mission.findUniqueOrThrow({ where: { id: mission.id } })).completedAt)
  assert.ok((await (await request(`/missions/${mission.id}/history`, 200, 'GET', undefined, session)).json()).some((row: { action: string }) => row.action === 'COMPLETED'))

  await request('/calendar/events', 201, 'POST', {
    title: 'Coordinación', startAt: day + 'T09:00:00-05:00', endAt: day + 'T10:00:00-05:00', type: 'MEETING',
    recurrence: 'DAILY', repeatsUntil: day, participantIds: [collaborator.id],
  }, session)
  assert.equal((await (await request(`/calendar?from=${day}&to=${day}`, 200, 'GET', undefined, login)).json()).events[0].title, 'Coordinación')

  const client = await (await request('/clients', 201, 'POST', { name: 'Empresa de prueba', type: 'COMPANY', taxId: '20000000002', contacts: [{ name: 'Contacto' }] }, session)).json()
  await request('/projects', 404, 'POST', { name: 'Invalido', clientId: foreignClient.id, type: 'INTERNAL', startOn: day, endOn: day }, session)
  const quote = await (await request('/quotations', 201, 'POST', {
    title: 'Servicio de prueba', clientId: client.id, status: 'APPROVED', validUntil: day, taxPct: '18', discountPct: '10',
    items: [{ description: 'Desarrollo', quantity: '2', unitPrice: '100.00' }],
  }, session)).json()
  assert.equal(quote.totals.total, '212.4')
  const pdf = await request(`/quotations/${quote.id}/pdf`, 200, 'GET', undefined, session)
  assert.equal(pdf.headers.get('content-type'), 'application/pdf')
  const bytes = await pdf.arrayBuffer()
  assert.equal(Buffer.from(bytes).subarray(0, 5).toString(), '%PDF-')
  const payload = { type: 'COLLABORATIVE', startOn: day, endOn: day }
  const project = await (await request(`/quotations/${quote.id}/project`, 201, 'POST', payload, session)).json()
  assert.equal((await (await request(`/quotations/${quote.id}/project`, 201, 'POST', payload, session)).json()).id, project.id)
  const task = await (await request(`/projects/${project.id}/tasks`, 201, 'POST', { title: 'Implementar' }, session)).json()
  await request(`/projects/${project.id}/tasks/${task.id}/status`, 200, 'PATCH', { status: 'DOING' }, session)
  assert.equal((await db.projectTask.findUniqueOrThrow({ where: { id: task.id } })).status, 'DOING')
  await request(`/projects/${project.id}/deliverables`, 201, 'POST', { title: 'Demo', dueOn: day }, session)
  const category = await (await request('/finances/categories', 201, 'POST', { name: 'Servicios de prueba', kind: 'INCOME' }, session)).json()
  await request('/finances/INCOME', 201, 'POST', { categoryId: category.id, projectId: project.id, description: 'Adelanto', amount: '100', bookedOn: day, dueOn: day }, session)
  assert.equal((await (await request(`/finances?from=${day}&to=${day}`, 200, 'GET', undefined, session)).json()).totals[0].receivable, '100')
  assert.match(await (await request(`/reports/export?from=${day}&to=${day}`, 200, 'GET', undefined, session)).text(), /Misiones/)

  const form = new FormData()
  form.set('title', 'Contrato'); form.set('kind', 'CONTRACT'); form.set('clientId', client.id); form.set('projectId', project.id)
  form.set('file', new Blob([bytes], { type: 'application/pdf' }), 'cotizacion.pdf')
  const document = await (await request('/documents', 201, 'POST', form, session)).json()
  assert.deepEqual((await request(`/documents/${document.id}/download`, 200, 'GET', undefined, session)).headers.get('content-type'), 'application/pdf')
  await request(`/documents/${document.id}/download`, 403, 'GET', undefined, login)
  await request('/external-applications/practicantes/settings', 200, 'PUT', { name: 'Practicantes', icon: 'graduation', url: 'https://example.com/practicantes', active: true }, session)
  assert.equal((await (await request('/external-applications/practicantes', 200, 'GET', undefined, login)).json()).active, true)

  const peerSession = jar()
  const peer = await (await request('/team', 201, 'POST', { name: 'Segundo socio', email: `${slug}-peer@example.com`, roleId: ownerRole.id, password }, session)).json()
  await request('/auth/login', 200, 'POST', { email: peer.email, password }, peerSession)
  await db.rolePermission.create({ data: { roleId: memberRole.id, permissionKey: 'innovation.read' } })
  const idea = await (await request('/innovation/ideas', 201, 'POST', {
    name: 'Producto ficticio para integración', category: 'Operaciones', description: 'Validación del ciclo de vida',
    brief: { mvp: 'Panel de operaciones', monetization: ['Suscripciones'], technologies: ['TypeScript'] },
  }, session)).json()
  await request(`/innovation/ideas/${idea.id}`, 404, 'GET', undefined, login)
  await request(`/innovation/ideas/${idea.id}/submit`, 201, 'POST', undefined, session)
  const round = await (await request(`/innovation/ideas/${idea.id}`, 200, 'GET', undefined, session)).json()
  const scores = Object.fromEntries(round.criteria.map((item: { key: string }) => [item.key, 4]))
  const score = await (await request(`/innovation/ideas/${idea.id}/evaluation`, 200, 'PUT', { scores }, session)).json()
  assert.equal(score.weightedScore, '4')
  await request(`/innovation/ideas/${idea.id}/vote`, 403, 'PUT', { decision: 'APPROVE' }, login)
  assert.equal((await (await request(`/innovation/ideas/${idea.id}/vote`, 200, 'PUT', { decision: 'APPROVE' }, session)).json()).status, 'EVALUATION')
  assert.equal((await (await request(`/innovation/ideas/${idea.id}/vote`, 200, 'PUT', { decision: 'APPROVE' }, peerSession)).json()).status, 'APPROVED')
  const innovation = await (await request(`/innovation/ideas/${idea.id}/product`, 201, 'POST', { type: 'COMMERCIAL', startOn: day, launchOn: day }, session)).json()
  const dev = `/innovation/products/${innovation.id}`
  await request(dev, 404, 'GET', undefined, login)
  const productData = { name: innovation.name, description: innovation.description, type: innovation.type, ownerId: owner.id,
    memberIds: [collaborator.id], startOn: day, launchOn: day, internalUse: true, models: ['Suscripciones'] }
  await request(dev, 200, 'PUT', productData, session)
  const detail = await (await request(dev, 200, 'GET', undefined, login)).json()
  assert.equal(detail.idea.id, idea.id)
  assert.equal(detail.columns.length, 6)
  assert.equal(detail.roadmap.length, 9)
  await request(dev + '/roadmap', 201, 'POST', { title: 'Hito', position: 11 }, session)
  const sprint = await (await request(dev + '/sprints', 201, 'POST', { name: 'Sprint de validación', goal: 'Preparar entrega',
    startOn: day, endOn: day, capacity: 8, status: 'ACTIVE', reviewAt: day + 'T11:00:00-05:00' }, session)).json()
  const item = await (await request(dev + '/work', 201, 'POST', {
    title: 'Verificar el prototipo', kind: 'STORY', priority: 'HIGH', points: 3, progress: 0,
    columnId: detail.columns[0].id, sprintId: sprint.id, assigneeId: collaborator.id, dueOn: day,
  }, session)).json()
  const linked = await db.developmentTask.findUniqueOrThrow({ where: { id: item.id } })
  assert.ok(linked.missionId)
  await request(`/missions/${linked.missionId}/completion`, 200, 'PATCH', { completed: true }, login)
  assert.equal((await db.developmentTask.findUniqueOrThrow({ where: { id: item.id } })).progress, 100)
  const agenda = await (await request(`/calendar?from=${day}&to=${day}`, 200, 'GET', undefined, login)).json()
  assert.ok(agenda.events.some((event: { title: string }) => event.title === 'Sprint Review · Sprint de validación'))
  await request(dev + '/comments', 201, 'POST', { taskId: item.id, body: 'Revisado en la prueba de integración.' }, login)
  const checks = await (await request(dev + '/quality', 201, 'POST', { kind: 'CHECK', status: 'OPEN', severity: 'HIGH', title: 'Validación previa' }, session)).json()
  const release = await (await request(dev + '/releases', 201, 'POST', { version: '1.0.0', releaseOn: day, changes: 'Primera publicación de prueba' }, session)).json()
  const deployment = { ownerId: owner.id, environment: 'PRODUCTION', status: 'SUCCESS', deployedOn: day, productionUrl: 'https://example.com/producto' }
  await request(dev + `/releases/${release.id}/deployments`, 409, 'POST', deployment, session)
  await request(dev + `/quality/${checks.id}`, 200, 'PUT', { kind: 'CHECK', status: 'PASSED', severity: 'HIGH', title: 'Validación previa' }, session)
  await request(dev + `/releases/${release.id}/deployments`, 201, 'POST', deployment, session)
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: innovation.id } })).status, 'DEPLOYED')

  const attachment = new FormData()
  attachment.set('title', 'Plan técnico'); attachment.set('kind', 'Arquitectura')
  attachment.set('file', new Blob([bytes], { type: 'application/pdf' }), 'plan.pdf')
  const resources = `/innovation/resources/product/${innovation.id}`
  const attached = await (await request(resources + '/file', 201, 'POST', attachment, session)).json()
  await request(resources + `/${attached.id}/download`, 200, 'GET', undefined, login)
  const source = await db.innovationResource.findUniqueOrThrow({ where: { id: attached.id } })
  await request(`/documents/${source.documentId}/download`, 404, 'GET', undefined, session)
  const metricMonth = day.slice(0, 7)
  await request(`/innovation/portfolio/${innovation.id}/metrics`, 200, 'PUT', {
    month: metricMonth, revenue: '100.00', expense: '30', recurring: '50', registered: 100, active: 30,
    custom: [{ name: 'Reservas', value: 10, unit: 'unidades' }],
  }, session)
  const portfolio = await (await request(`/innovation/portfolio?month=${metricMonth}&compare=${metricMonth}`, 200, 'GET', undefined, session)).json()
  assert.equal(portfolio.deployed, 1)
  assert.equal(portfolio.current[0].profit, '70')
  assert.equal(portfolio.products[0].metric.source, 'MANUAL')
  assert.equal((await (await request(`/innovation/portfolio/${innovation.id}`, 200, 'GET', undefined, login)).json()).metrics[0].revenue, null)
  const appBody = { ownerId: owner.id, productId: innovation.id, name: 'Aplicación de la prueba', category: 'Operación',
    status: 'ACTIVE', architecture: 'TECH_TOWER', showInCity: true, roleKeys: ['PARTNER'] }
  const app = await (await request('/innovation/apps', 201, 'POST', appBody, session)).json()
  const city = async () => (await request('/innovation/apps/city', 200, 'GET', undefined, session)).json()
  assert.equal((await city())[0].id, app.id)
  await request(`/innovation/apps/${app.id}/launch`, 404, 'GET', undefined, login)
  assert.equal((await (await request(`/innovation/apps/${app.id}/launch`, 200, 'GET', undefined, session)).json()).url, deployment.productionUrl)
  await request(`/innovation/apps/${app.id}`, 200, 'PUT', { ...appBody, status: 'DISABLED' }, session)
  assert.deepEqual(await city(), [])
  await request(`/innovation/apps/${app.id}`, 200, 'PUT', appBody, session)
  assert.equal((await city())[0].building.positionX, app.building.positionX)
  await request('/auth/logout', 204, 'POST', undefined, session)
  await request('/auth/me', 401, 'GET', undefined, session)
})
