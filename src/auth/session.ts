import { createParamDecorator, type ExecutionContext, SetMetadata, UnauthorizedException } from '@nestjs/common'
import type { Request } from 'express'
import type { PermissionKey } from '../roles/permissions'

export type Actor = {
  id: string; orgId: string; name: string; email: string; role: string; roleKey: string; initials: string; permissions: string[]
}

export type AuthRequest = Request & { actor?: Actor }
export const Public = () => SetMetadata('public', true)
export const Require = (...permissions: PermissionKey[]) => SetMetadata('permissions', permissions)
export const Current = createParamDecorator((_: unknown, context: ExecutionContext) => {
  const actor = context.switchToHttp().getRequest<AuthRequest>().actor
  if (!actor) throw new UnauthorizedException()
  return actor
})
