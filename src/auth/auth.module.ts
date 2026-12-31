import { Body, Controller, Get, Global, HttpCode, Injectable, Module, Post, Req, Res, ForbiddenException, type CanActivate, type ExecutionContext } from '@nestjs/common'
import { APP_GUARD, Reflector } from '@nestjs/core'
import { JwtModule } from '@nestjs/jwt'
import { ApiBody, ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import { Throttle } from '@nestjs/throttler'
import type { Request, Response } from 'express'
import { z } from 'zod'
import { email, Validate } from '../common/validation'
import { AuthService } from './auth.service'
import { Current, Public, type Actor, type AuthRequest } from './session'

const login = z.strictObject({ email, password: z.string().min(1).max(128), remember: z.boolean().default(false) })

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly auth: AuthService, private readonly reflector: Reflector) {}
  async canActivate(context: ExecutionContext) {
    const targets = [context.getHandler(), context.getClass()]
    if (this.reflector.getAllAndOverride<boolean>('public', targets)) return true
    const request = context.switchToHttp().getRequest<AuthRequest>()
    request.actor = await this.auth.fromAccess(request.cookies?.m3_access)
    const required = this.reflector.getAllAndOverride<string[]>('permissions', targets) ?? []
    if (!required.every((permission) => request.actor!.permissions.includes(permission))) {
      throw new ForbiddenException('Tu rol no tiene acceso a esta operación.')
    }
    return true
  }
}

@ApiTags('Autenticación')
@Controller('auth')
class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle({ default: { limit: 8, ttl: 60000 } })
  @Post('login')
  @HttpCode(200)
  @ApiBody({ schema: { type: 'object', required: ['email', 'password'], properties: {
    email: { type: 'string', format: 'email' }, password: { type: 'string', format: 'password' }, remember: { type: 'boolean' },
  } } })
  login(@Body(new Validate(login)) body: z.output<typeof login>, @Res({ passthrough: true }) res: Response) {
    return this.auth.login(body.email, body.password, body.remember, res)
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.auth.rotate(req.cookies?.m3_refresh, res)
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.auth.logout(req.cookies?.m3_access, req.cookies?.m3_refresh, res)
  }

  @ApiCookieAuth('m3_access')
  @Get('me')
  me(@Current() actor: Actor) { return actor }
}

@Global()
@Module({
  imports: [JwtModule.register({})], controllers: [AuthController],
  providers: [AuthService, { provide: APP_GUARD, useClass: SessionGuard }], exports: [AuthService],
})
export class AuthModule {}
