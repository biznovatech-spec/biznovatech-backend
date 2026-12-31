import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DateTime } from 'luxon'
import { hashPassword, validPassword } from '../src/auth/password'
import { occurrences } from '../src/calendar/occurrences'
import { csvEscape, ZONE } from '../src/common/validation'
import { quotationTotals } from '../src/quotations/quotation-money'
import { majority, outcome, weightedScore } from '../src/innovation/decision'
import { hasCycle } from '../src/innovation/scrum'
import { citySlot } from '../src/innovation/applications.module'

test('scrypt genera un salt distinto y valida la contraseña original', async () => {
  const original = 'Local-Prueba-2026'
  const first = await hashPassword(original)
  assert.notEqual(first, await hashPassword(original))
  assert.equal(await validPassword(original, first), true)
  assert.equal(await validPassword('contraseña diferente', first), false)
})

test('cotización calcula líneas, descuento e impuesto con aritmética decimal', () => {
  const totals = quotationTotals([{ quantity: '3', unitPrice: '0.10' }, { quantity: '1', unitPrice: '100' }], '10', '18')
  assert.equal(totals.subtotal.toFixed(2), '100.30')
  assert.equal(totals.discount.toFixed(2), '10.03')
  assert.equal(totals.tax.toFixed(2), '16.25')
  assert.equal(totals.total.toFixed(2), '106.52')
})

test('recurrencia mensual conserva hora local y fecha final en Lima', () => {
  const from = DateTime.fromISO('2026-02-01', { zone: ZONE })
  const event = { id: 'serie', startAt: new Date('2026-01-31T14:00:00Z'), endAt: new Date('2026-01-31T15:00:00Z'),
    recurrence: 'MONTHLY' as const, repeatsUntil: new Date('2026-03-31') }
  assert.deepEqual(occurrences(event, from, from.plus({ months: 3 })).map((item) => item.startAt.toISOString()),
    ['2026-02-28T14:00:00.000Z', '2026-03-31T14:00:00.000Z'])
})

test('CSV protege valores de texto que comienzan con fórmulas y escapa comillas', () => {
  assert.equal(csvEscape('=1+1'), `"'=1+1"`)
  assert.equal(csvEscape('Nombre "M3"'), '"Nombre ""M3"""')
})

test('la mayoría y los pesos resuelven las evaluaciones sin favorecer empates', () => {
  assert.equal(majority(3), 2)
  assert.equal(outcome(['APPROVE', 'REJECT', 'POSTPONE'], 2), 'EVALUATION')
  assert.equal(outcome(['APPROVE', 'APPROVE', 'POSTPONE'], 2), 'APPROVED')
  assert.equal(outcome(['CHANGES', 'CHANGES'], 2), 'CHANGES')
  assert.equal(weightedScore([{ key: 'value', weight: 3 }, { key: 'effort', weight: 1 }], { value: 5, effort: 2 }), 4.25)
})

test('el backlog detecta dependencias cíclicas y la ciudad asigna posiciones únicas', () => {
  const graph = new Map([['B', ['C']], ['C', ['A']]])
  assert.equal(hasCycle(graph, 'A', ['B']), true)
  assert.equal(hasCycle(graph, 'D', ['B']), false)
  const slots = Array.from({ length: 160 }, (_, index) => citySlot(index))
  assert.equal(new Set(slots.map((slot) => JSON.stringify(slot))).size, slots.length)
  assert.ok(slots.every((slot) => Math.max(Math.abs(slot.positionX), Math.abs(slot.positionZ)) >= 8.72))
})
