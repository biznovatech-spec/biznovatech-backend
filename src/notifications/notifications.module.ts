import { Controller, Get, Module, Param, Patch } from '@nestjs/common'
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import { Current, Require, type Actor } from '../auth/session'
import { Database } from '../common/database'
import { id, Validate } from '../common/validation'

@ApiTags('Notificaciones')
@ApiCookieAuth('m3_access')
@Controller('notifications')
@Require('workspace')
class NotificationsController {
  constructor(private readonly db: Database) {}
  @Get() list(@Current() actor: Actor) {
    return this.db.notification.findMany({ where: { userId: actor.id }, take: 50, orderBy: { createdAt: 'desc' } })
  }
  @Patch(':id/read') read(@Current() actor: Actor, @Param('id', new Validate(id)) notificationId: string) {
    return this.db.notification.update({ where: { id: notificationId, userId: actor.id }, data: { readAt: new Date() } })
  }
}

@Module({ controllers: [NotificationsController] })
export class NotificationsModule {}
