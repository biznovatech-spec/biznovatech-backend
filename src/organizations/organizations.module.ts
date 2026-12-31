import { Controller, Get, Module } from '@nestjs/common'
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import { Current, Require, type Actor } from '../auth/session'
import { Database } from '../common/database'

@ApiTags('Organización')
@ApiCookieAuth('m3_access')
@Controller('organization')
class OrganizationsController {
  constructor(private readonly db: Database) {}
  @Get() @Require('workspace')
  get(@Current() actor: Actor) {
    return this.db.organization.findUniqueOrThrow({ where: { id: actor.orgId }, select: { id: true, name: true, slug: true } })
  }
}

@Module({ controllers: [OrganizationsController] })
export class OrganizationsModule {}
