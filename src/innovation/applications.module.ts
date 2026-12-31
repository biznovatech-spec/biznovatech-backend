import { BadRequestException, Controller, Get, Module, Param, Post, Put } from '@nestjs/common'
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import { AppArchitecture, InternalAppStatus, type Prisma } from '@prisma/client'
import { z } from 'zod'
import { Current, Require, type Actor } from '../auth/session'
import { audit } from '../audit/audit'
import { Database } from '../common/database'
import { BodyDto, found, id, notes, optionalId, text, Validate } from '../common/validation'
import { can, optionalUrl, peopleIn, person, productFor } from './shared'

const form = z.strictObject({
  ownerId: id, productId: optionalId, name: text(100), category: text(75), description: notes, logoUrl: optionalUrl, url: optionalUrl,
  status: z.enum(InternalAppStatus), architecture: z.enum(AppArchitecture), showInCity: z.boolean(),
  roleKeys: z.array(z.enum(['PARTNER', 'ADMIN', 'LEAD', 'MEMBER'])).max(4).default([]).transform((roles) => [...new Set(roles)]),
  sortOrder: z.number().int().min(0).max(10000).default(0),
})
const related = { building: true, owner: person, product: { select: { id: true, name: true, url: true } } } as const
const access = (actor: Actor): Prisma.InternalApplicationWhereInput => ({ orgId: actor.orgId, status: 'ACTIVE',
  OR: [{ roleKeys: { isEmpty: true } }, { roleKeys: { has: actor.roleKey } }],
  AND: [{ OR: [{ productId: null }, { product: { status: { in: ['DEPLOYED', 'MAINTENANCE'] } } }] }],
})

export function citySlot(slot: number) {
  let left = slot
  for (let radius = 2; ; radius++) {
    const positions = Array.from({ length: radius * 2 + 1 }, (_, index) => index - radius)
    const ring = positions.flatMap((n) => n === -radius || n === radius
      ? [[n, -radius], [n, radius], [n, 0], ...positions.filter((m) => m !== 0 && Math.abs(m) !== radius).map((m) => [n, m])]
      : [[n, -radius], [n, radius]])
    ring.sort(([ax, az], [bx, bz]) => (Math.abs(ax) + Math.abs(az)) - (Math.abs(bx) + Math.abs(bz)))
    if (left < ring.length) {
      const [x, z] = ring[left]
      return { positionX: x * 4.36, positionZ: z * 4.36 }
    }
    left -= ring.length
  }
}

@ApiTags('Innovación · Apps internas') @ApiCookieAuth('m3_access')
@Controller('innovation/apps')
class ApplicationsController {
  constructor(private readonly db: Database) {}

  @Get() @Require('innovation.read')
  async list(@Current() actor: Actor) {
    const managing = can(actor, 'innovation.publish')
    const [applications, interns] = await Promise.all([
      this.db.internalApplication.findMany({ where: managing ? { orgId: actor.orgId } : access(actor), include: related, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
      this.db.externalApplication.findUnique({ where: { orgId_key: { orgId: actor.orgId, key: 'practicantes' } },
        select: { name: true, url: true, active: true, icon: true } }),
    ])
    return { applications, interns: interns ? { ...interns, url: interns.active ? interns.url : null } : { name: 'Practicantes', url: null, active: false, icon: 'graduation' } }
  }
  @Get('city') @Require('workspace')
  async city(@Current() actor: Actor) {
    const rows = await this.db.internalApplication.findMany({ where: { ...access(actor), showInCity: true, building: { isNot: null } },
      select: { id: true, name: true, architecture: true, url: true, productId: true, building: { select: { positionX: true, positionZ: true } } },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] })
    return rows.map((row) => ({ ...row, url: row.productId ? null : row.url }))
  }
  @Get(':id/launch') @Require('workspace')
  async launch(@Current() actor: Actor, @Param('id', new Validate(id)) app: string) {
    const row = found(await this.db.internalApplication.findFirst({ where: { ...access(actor), id: app }, include: related }))
    return { ...row, url: row.product?.url ?? row.url }
  }

  private save(actor: Actor, data: z.output<typeof form>, id?: string) {
    return this.db.$transaction(async (db) => {
      await peopleIn(db, actor.orgId, [data.ownerId])
      const old = id ? found(await db.internalApplication.findFirst({ where: { id, orgId: actor.orgId }, include: related })) : null
      if (data.productId) {
        const product = await productFor(db, actor, data.productId)
        if (data.status === 'ACTIVE' && (!(product.type === 'INTERNAL' || product.internalUse) || !['DEPLOYED', 'MAINTENANCE'].includes(product.status) || !product.url)) {
          throw new BadRequestException('Selecciona un producto de uso interno desplegado con URL de producción.')
        }
      } else if (data.status === 'ACTIVE' && !data.url) throw new BadRequestException('Indica una URL para publicar una aplicación externa.')
      const row = old
        ? await db.internalApplication.update({ where: { id: old.id, orgId: actor.orgId }, data, include: related })
        : await db.internalApplication.create({ data: { ...data, orgId: actor.orgId }, include: related })
      const needsSlot = row.status === 'ACTIVE' && row.showInCity && !row.building
      if (needsSlot) {
        const last = await db.cityBuilding.aggregate({ where: { orgId: actor.orgId }, _max: { slot: true } })
        const slot = (last._max.slot ?? -1) + 1
        await db.cityBuilding.create({ data: { orgId: actor.orgId, applicationId: row.id, slot, ...citySlot(slot) } })
      }
      await audit(db, actor, 'innovation-app', row.id, old ? 'UPDATED' : 'CREATED', row.name, { status: row.status, showInCity: row.showInCity })
      return db.internalApplication.findUniqueOrThrow({ where: { id: row.id }, include: related })
    }, { isolationLevel: 'Serializable' })
  }
  @Post() @Require('innovation.read', 'innovation.publish')
  create(@Current() actor: Actor, @BodyDto(form) data: z.output<typeof form>) { return this.save(actor, data) }
  @Put(':id') @Require('innovation.read', 'innovation.publish')
  edit(@Current() actor: Actor, @Param('id', new Validate(id)) app: string, @BodyDto(form) data: z.output<typeof form>) { return this.save(actor, data, app) }
}

@Module({ controllers: [ApplicationsController] })
export class ApplicationsModule {}
