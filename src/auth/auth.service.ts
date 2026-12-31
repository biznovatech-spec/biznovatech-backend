import { Injectable, UnauthorizedException } from '@nestjs/common'
import { JwtService } from '@nestjs/jwt'
import { Prisma } from '@prisma/client'
import { randomUUID } from 'node:crypto'
import type { Response } from 'express'
import { Database } from '../common/database'
import { config } from '../config/runtime'
import { tokenHash, validPassword } from './password'
import type { Actor } from './session'

const ACCESS_SECONDS = 600
const sessionSelect = { user: { include: { role: { include: { permissions: true } } } } } satisfies Prisma.SessionInclude
const access = 'm3_access'
const refresh = 'm3_refresh'
const cookie = { httpOnly: true, secure: config.production, sameSite: 'lax' as const }
type Claims = { sub: string; sid: string; kind: 'access' | 'refresh' }
type UserWithRole = Prisma.SessionGetPayload<{ include: typeof sessionSelect }>['user']

function identity(user: UserWithRole): Actor {
  return {
    id: user.id, orgId: user.orgId, name: user.name, email: user.email, role: user.role.name, roleKey: user.role.key,
    initials: user.name.split(/\s+/).slice(0, 2).map((name) => Array.from(name)[0]).join('').toUpperCase(),
    permissions: user.role.permissions.map(({ permissionKey }) => permissionKey),
  }
}

@Injectable()
export class AuthService {
  constructor(private readonly db: Database, private readonly jwt: JwtService) {}

  private sign(userId: string, sessionId: string, kind: Claims['kind'], seconds: number) {
    return this.jwt.signAsync({ sid: sessionId, kind }, {
      subject: userId, jwtid: randomUUID(), algorithm: 'HS256', issuer: 'm3-workspace',
      audience: `m3-${kind}`, expiresIn: seconds,
      secret: kind === 'access' ? config.JWT_ACCESS_SECRET : config.JWT_REFRESH_SECRET,
    })
  }

  private async verify(token: string | undefined, kind: Claims['kind']) {
    if (!token) throw new UnauthorizedException('Inicia sesión para continuar.')
    try {
      const claims = await this.jwt.verifyAsync<Claims>(token, {
        algorithms: ['HS256'], issuer: 'm3-workspace', audience: `m3-${kind}`,
        secret: kind === 'access' ? config.JWT_ACCESS_SECRET : config.JWT_REFRESH_SECRET,
      })
      if (claims.kind === kind) return claims
    } catch { /* Invalid or expired session. */ }
    throw new UnauthorizedException('La sesión expiró.')
  }

  private async setCookies(res: Response, userId: string, sessionId: string, token: string, remember: boolean, ttl: number) {
    res.cookie(access, await this.sign(userId, sessionId, 'access', ACCESS_SECONDS),
      { ...cookie, path: '/api', ...(remember ? { maxAge: ACCESS_SECONDS * 1000 } : {}) })
    res.cookie(refresh, token, { ...cookie, path: '/api/auth', ...(remember ? { maxAge: ttl * 1000 } : {}) })
  }

  async login(email: string, password: string, remember: boolean, res: Response) {
    const user = await this.db.user.findUnique({ where: { email }, include: { role: { include: { permissions: true } } } })
    if (!(await validPassword(password, user?.passwordHash)) || !user?.active) {
      throw new UnauthorizedException('El correo o la contraseña no son correctos.')
    }
    const id = randomUUID()
    const time = remember ? 30 * 86400 : 12 * 3600
    const token = await this.sign(user.id, id, 'refresh', time)
    await this.db.session.create({ data: { id, userId: user.id, remember, refreshHash: tokenHash(token), expiresAt: new Date(Date.now() + time * 1000) } })
    await this.setCookies(res, user.id, id, token, remember, time)
    return identity(user)
  }

  async fromAccess(token: string | undefined) {
    const claims = await this.verify(token, 'access')
    const session = await this.db.session.findFirst({
      where: { id: claims.sid, userId: claims.sub, revokedAt: null, expiresAt: { gt: new Date() }, user: { active: true } },
      include: sessionSelect,
    })
    if (!session) throw new UnauthorizedException('La sesión expiró.')
    return identity(session.user)
  }

  async rotate(token: string | undefined, res: Response) {
    const claims = await this.verify(token, 'refresh')
    const where = { id: claims.sid, userId: claims.sub, refreshHash: tokenHash(token!),
      revokedAt: null, expiresAt: { gt: new Date() }, user: { active: true } }
    const session = await this.db.session.findFirst({ where, include: sessionSelect })
    if (!session) throw new UnauthorizedException('La sesión expiró.')
    const ttl = Math.floor((session.expiresAt.getTime() - Date.now()) / 1000)
    if (ttl < 1) throw new UnauthorizedException('La sesión expiró.')
    const next = await this.sign(claims.sub, claims.sid, 'refresh', ttl)
    const update = await this.db.session.updateMany({ where, data: { refreshHash: tokenHash(next) } })
    if (update.count !== 1) throw new UnauthorizedException('La sesión ya fue renovada.')
    await this.setCookies(res, claims.sub, claims.sid, next, session.remember, ttl)
    return identity(session.user)
  }

  async logout(accessToken: string | undefined, refreshToken: string | undefined, res: Response) {
    const claims = await this.verify(refreshToken, 'refresh').catch(() => this.verify(accessToken, 'access').catch(() => null))
    if (claims) await this.db.session.updateMany({ where: { id: claims.sid, userId: claims.sub, revokedAt: null }, data: { revokedAt: new Date() } })
    res.clearCookie(access, { ...cookie, path: '/api' })
    res.clearCookie(refresh, { ...cookie, path: '/api/auth' })
  }
}
