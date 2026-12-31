import { Controller, ForbiddenException, Get, Injectable, Module, Param, Post, Put } from '@nestjs/common'
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { audit } from '../audit/audit'
import { hashPassword } from '../auth/password'
import { Current, Require, type Actor } from '../auth/session'
import { Database } from '../common/database'
import { BodyDto, email, found, id, text, Validate } from '../common/validation'

const profile = z.strictObject({ name: text(100), email, title: z.string().trim().max(120).default(''), roleId: id, active: z.boolean().default(true) })
const password = z.string().min(12).max(128)
const create = profile.extend({ password })
const update = profile.extend({ password: password.optional() })
const summary = {
  id: true, name: true, email: true, title: true, active: true, createdAt: true, roleId: true,
  role: { select: { id: true, name: true, key: true } },
} satisfies Prisma.UserSelect

@Injectable()
class TeamService {
  constructor(private readonly db: Database) {}

  directory(actor: Actor) {
    return this.db.user.findMany({ where: { orgId: actor.orgId, active: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } })
  }

  list(actor: Actor) {
    return this.db.user.findMany({ where: { orgId: actor.orgId, ...(actor.permissions.includes('team.write') ? {} : { active: true }) },
      select: { ...summary, memberships: { select: { lead: true, project: { select: { id: true, name: true, status: true } } } },
        _count: { select: { missions: { where: { completedAt: null } }, tasks: { where: { status: { not: 'DONE' } } } } } },
      orderBy: [{ active: 'desc' }, { name: 'asc' }] })
  }

  async activity(actor: Actor, userId: string) {
    if (userId !== actor.id && !actor.permissions.includes('team.write')) throw new ForbiddenException()
    found(await this.db.user.findFirst({ where: { id: userId, orgId: actor.orgId }, select: { id: true } }))
    return this.db.auditLog.findMany({ where: { orgId: actor.orgId, actorId: userId }, take: 50, orderBy: { createdAt: 'desc' } })
  }

  async save(actor: Actor, form: z.output<typeof update>, userId?: string) {
    const { password, ...body } = form
    const passwordHash = password ? await hashPassword(password) : undefined
    return this.db.$transaction(async (db) => {
      const role = found(await db.role.findFirst({ where: { id: body.roleId, orgId: actor.orgId } }))
      const old = userId ? found(await db.user.findFirst({ where: { id: userId, orgId: actor.orgId }, select: summary })) : null
      const canManageRoles = actor.permissions.includes('roles.write')
      if (!canManageRoles && (role.key === 'PARTNER' || old?.role.key === 'PARTNER')) throw new ForbiddenException('Solo un socio puede gestionar cuentas de socios.')
      if (userId === actor.id && (!body.active || role.id !== old?.roleId)) throw new ForbiddenException('Otra persona debe modificar tu rol o estado.')
      const user = old
        ? await db.user.update({ where: { id: old.id, orgId: actor.orgId }, data: { ...body, passwordHash }, select: summary })
        : await db.user.create({ data: { ...body, orgId: actor.orgId, passwordHash: passwordHash! }, select: summary })
      if (old && (passwordHash || !body.active)) await db.session.updateMany({ where: { userId: old.id, revokedAt: null }, data: { revokedAt: new Date() } })
      await audit(db, actor, 'user', user.id, !old ? 'CREATED' : !user.active ? 'DEACTIVATED' : 'UPDATED', user.name)
      return user
    })
  }
}

@ApiTags('Equipo')
@ApiCookieAuth('m3_access')
@Controller('team')
class TeamController {
  constructor(private readonly service: TeamService) {}
  @Get('directory') @Require('workspace') directory(@Current() actor: Actor) { return this.service.directory(actor) }
  @Get() @Require('team.read') list(@Current() actor: Actor) { return this.service.list(actor) }
  @Get(':id/activity') @Require('team.read')
  activity(@Current() actor: Actor, @Param('id', new Validate(id)) userId: string) { return this.service.activity(actor, userId) }
  @Post() @Require('team.write')
  add(@Current() actor: Actor, @BodyDto(create) body: z.output<typeof create>) { return this.service.save(actor, body) }
  @Put(':id') @Require('team.write')
  update(@Current() actor: Actor, @Param('id', new Validate(id)) userId: string, @BodyDto(update) body: z.output<typeof update>) {
    return this.service.save(actor, body, userId)
  }
}

@Module({ controllers: [TeamController], providers: [TeamService] })
export class UsersModule {}
