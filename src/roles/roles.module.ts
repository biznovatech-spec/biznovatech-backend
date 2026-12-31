import { Controller, ForbiddenException, Get, Module, Param, Put } from '@nestjs/common'
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import { z } from 'zod'
import { Current, Require, type Actor } from '../auth/session'
import { audit } from '../audit/audit'
import { Database } from '../common/database'
import { BodyDto, found, id, Validate } from '../common/validation'
import { permissions } from './permissions'

const update = z.strictObject({ permissions: z.array(z.enum(permissions)).max(permissions.length).transform((values) => [...new Set(values)]) })
@ApiTags('Roles')
@ApiCookieAuth('m3_access')
@Controller('roles')
class RolesController {
  constructor(private readonly db: Database) {}

  @Get() @Require('team.write')
  async list(@Current() actor: Actor) {
    const roles = await this.db.role.findMany({ where: { orgId: actor.orgId }, include: { permissions: true }, orderBy: { name: 'asc' } })
    return { roles: roles.map((role) => ({ ...role, permissions: role.permissions.map((row) => row.permissionKey) })), permissions }
  }

  @Put(':id/permissions') @Require('roles.write')
  update(@Current() actor: Actor, @Param('id', new Validate(id)) roleId: string, @BodyDto(update) form: z.output<typeof update>) {
    return this.db.$transaction(async (db) => {
      const role = found(await db.role.findFirst({ where: { id: roleId, orgId: actor.orgId } }))
      if (role.key === 'PARTNER') throw new ForbiddenException('El rol Socio conserva el acceso de administración.')
      const values = [...new Set(['workspace', ...form.permissions])]
      if (values.includes('roles.write')) throw new ForbiddenException('La edición de permisos se reserva a socios.')
      await db.role.update({ where: { id: role.id, orgId: actor.orgId }, data: { permissions: {
        deleteMany: {}, create: values.map((permissionKey) => ({ permissionKey })),
      } } })
      await audit(db, actor, 'role', role.id, 'UPDATED', role.name, { permissions: values })
      return { ...role, permissions: values }
    })
  }
}

@Module({ controllers: [RolesController] })
export class RolesModule {}
