import { DateTime } from 'luxon'
import type { Recurrence } from '@prisma/client'
import { ZONE } from '../common/validation'

type Timing = { id: string; startAt: Date; endAt: Date; recurrence: Recurrence; repeatsUntil: Date | null }

export function occurrences<T extends Timing>(event: T, from: DateTime, until: DateTime) {
  const start = DateTime.fromJSDate(event.startAt, { zone: ZONE })
  const duration = event.endAt.getTime() - event.startAt.getTime()
  if (event.recurrence === 'NONE') return +start < +until && +start + duration > +from ? [event] : []
  const unit = ({ DAILY: 'days', WEEKLY: 'weeks', MONTHLY: 'months' } as const)[event.recurrence]
  const lower = from.minus({ milliseconds: duration })
  const limit = event.repeatsUntil ? DateTime.fromISO(event.repeatsUntil.toISOString().slice(0, 10), { zone: ZONE }).endOf('day') : until
  const results: T[] = []
  for (let index = Math.max(0, Math.floor(lower.diff(start, unit).get(unit)) - 1); results.length < 370; index++) {
    const occurrence = start.plus({ [unit]: index })
    if (+occurrence >= +until || +occurrence > +limit) break
    if (+occurrence + duration > +from) results.push({
      ...event, startAt: occurrence.toJSDate(), endAt: occurrence.plus({ milliseconds: duration }).toJSDate(),
    })
  }
  return results
}
