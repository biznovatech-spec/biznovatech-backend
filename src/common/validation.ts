import { BadRequestException, Body, NotFoundException, Query, type PipeTransform } from '@nestjs/common'
import { ApiBody, ApiQuery } from '@nestjs/swagger'
import type { SchemaObject } from '@nestjs/swagger/dist/interfaces/open-api-spec.interface'
import { DateTime } from 'luxon'
import { z } from 'zod'

export const ZONE = 'America/Lima'
export const isoDay = z.iso.date()
export const date = isoDay.transform((day) => new Date(`${day}T00:00:00.000Z`))
export function today() { return DateTime.now().setZone(ZONE).toISODate()! }
export const text = (max = 180) => z.string().trim().min(1).max(max)
export const notes = z.string().trim().max(5000).default('')
export const email = z.email().max(200).trim().toLowerCase()
export const id = z.uuid()
export const optionalId = id.nullable().default(null)
export const currency = z.string().regex(/^[A-Z]{3}$/).default('PEN')
export const amount = z.string().regex(/^\d{1,10}(?:\.\d{1,2})?$/, 'Indica un importe válido.')
export const dateRange = z.strictObject({ from: date, to: date }).refine(({ from, to }) =>
  from <= to && to.getTime() - from.getTime() <= 366 * 86400000, 'Selecciona un periodo de hasta 366 días.')
export const csvEscape = (value: unknown) => {
  const text = String(value ?? '')
  const safe = /^[\s\u0000-\u001f]*[=+\-@]/.test(text) ? `'${text}` : text
  return `"${safe.replace(/"/g, '""')}"`
}

export class Validate<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: z.ZodType<T>) {}
  transform(input: unknown) {
    const result = this.schema.safeParse(input)
    if (!result.success) throw new BadRequestException({
      message: 'Revisa los datos ingresados.',
      fields: result.error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })),
    })
    return result.data
  }
}

function describe(schema: z.ZodType): SchemaObject {
  const { $schema: _version, ...json } = z.toJSONSchema(schema, { target: 'openapi-3.0', io: 'input', unrepresentable: 'any' })
  return json as SchemaObject
}

export function BodyDto(schema: z.ZodType): ParameterDecorator {
  return (target, key, index) => {
    Body(new Validate(schema))(target, key, index)
    if (key !== undefined) ApiBody({ schema: describe(schema) })(target, key, Object.getOwnPropertyDescriptor(target, key)!)
  }
}

export function QueryDto(schema: z.ZodType): ParameterDecorator {
  return (target, key, index) => {
    Query(new Validate(schema))(target, key, index)
    if (key === undefined) return
    const details = describe(schema)
    for (const [name, value] of Object.entries(details.properties ?? {})) {
      ApiQuery({ name, required: details.required?.includes(name), schema: value })(target, key, Object.getOwnPropertyDescriptor(target, key)!)
    }
  }
}

export function found<T>(record: T | null) {
  if (!record) throw new NotFoundException('Registro no encontrado.')
  return record
}
