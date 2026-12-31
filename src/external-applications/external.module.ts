import { Controller, Get, Module, Put } from '@nestjs/common'
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import { z } from 'zod'
import { Current, Require, type Actor } from '../auth/session'
import { audit } from '../audit/audit'
import { Database } from '../common/database'
import { BodyDto, text } from '../common/validation'

const key = 'practicantes'
const defaults = { key, name: 'Practicantes', url: null, icon: 'graduation', active: false }
const form = z.strictObject({
  name: text(100), icon: z.enum(['graduation', 'people', 'briefcase', 'link']), active: z.boolean(),
  url: z.url({ protocol: /^https?$/ }).max(1000).refine((value) => {
    const parsed = new URL(value)
    return !parsed.username && !parsed.password
  }, 'La URL debe ser pública y no incluir credenciales.').nullable(),
}).refine((row) => !row.active || row.url, { path: ['url'], message: 'Indica una URL para activar el enlace.' })

@ApiTags('Aplicaciones externas')
@ApiCookieAuth('m3_access')
@Controller('external-applications')
class ExternalController {
  constructor(private readonly db: Database) {}

  @Get('practicantes') @Require('workspace')
  async display(@Current() actor: Actor) {
    const record = await this.db.externalApplication.findUnique({ where: { orgId_key: { orgId: actor.orgId, key } } }) ?? defaults
    return { key, name: record.name, icon: record.icon, active: record.active, url: record.active ? record.url : null }
  }

  @Get('practicantes/settings') @Require('external.write')
  async settings(@Current() actor: Actor) {
    return await this.db.externalApplication.findUnique({ where: { orgId_key: { orgId: actor.orgId, key } } }) ?? defaults
  }

  @Put('practicantes/settings') @Require('external.write')
  update(@Current() actor: Actor, @BodyDto(form) body: z.output<typeof form>) {
    return this.db.$transaction(async (db) => {
      const row = await db.externalApplication.upsert({
        where: { orgId_key: { orgId: actor.orgId, key } }, create: { ...body, orgId: actor.orgId, key }, update: body,
      })
      await audit(db, actor, 'external', row.id, 'UPDATED', row.name)
      return row
    })
  }
}

@Module({ controllers: [ExternalController] })
export class ExternalModule {}
