import 'reflect-metadata'
import { ArgumentsHost, Catch, Controller, ExceptionFilter, Get, HttpException, Logger, Module } from '@nestjs/common'
import { APP_GUARD, NestFactory } from '@nestjs/core'
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger'
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler'
import { Prisma } from '@prisma/client'
import cookieParser from 'cookie-parser'
import helmet from 'helmet'
import type { NextFunction, Request, Response } from 'express'
import { config, origins } from './config/runtime'
import { AuthModule } from './auth/auth.module'
import { Public } from './auth/session'
import { DatabaseModule } from './common/database'
import { UsersModule } from './users/users.module'
import { RolesModule } from './roles/roles.module'
import { MissionsModule } from './missions/missions.module'
import { CalendarModule } from './calendar/calendar.module'
import { ClientsModule } from './clients/clients.module'
import { ProjectsModule } from './projects/projects.module'
import { FinancesModule } from './finances/finances.module'
import { QuotationsModule } from './quotations/quotations.module'
import { DocumentsModule } from './documents/documents.module'
import { ReportsModule } from './reports/reports.module'
import { DashboardModule } from './dashboard/dashboard.module'
import { ExternalModule } from './external-applications/external.module'
import { OrganizationsModule } from './organizations/organizations.module'
import { NotificationsModule } from './notifications/notifications.module'
import { IdeasModule } from './innovation/ideas.module'
import { DevelopmentModule } from './innovation/development.module'
import { PortfolioModule } from './innovation/portfolio.module'
import { ApplicationsModule } from './innovation/applications.module'
import { ResourcesModule } from './innovation/resources.module'
import { RemindersModule } from './innovation/reminders.module'

@Controller()
class HealthController {
  @Get('health') @Public() health() { return { status: 'ok' } }
}

@Module({
  imports: [
    DatabaseModule, ThrottlerModule.forRoot([{ ttl: 60_000, limit: 240 }]), AuthModule, UsersModule, RolesModule,
    MissionsModule, CalendarModule, ClientsModule, ProjectsModule, FinancesModule, QuotationsModule, DocumentsModule,
    ReportsModule, DashboardModule, ExternalModule, OrganizationsModule, NotificationsModule,
    IdeasModule, DevelopmentModule, PortfolioModule, ApplicationsModule, ResourcesModule, RemindersModule,
  ],
  controllers: [HealthController], providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
class AppModule {}

@Catch()
class Errors implements ExceptionFilter {
  private readonly logger = new Logger('API')
  catch(error: unknown, context: ArgumentsHost) {
    const res = context.switchToHttp().getResponse<Response>()
    if (res.headersSent) return res.end()
    if (error instanceof HttpException) {
      const body = error.getResponse()
      return res.status(error.getStatus()).json(typeof body === 'string' ? { message: body } : body)
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2025') return res.status(404).json({ message: 'Registro no encontrado.' })
      if (['P2002', 'P2003', 'P2034'].includes(error.code)) return res.status(409).json({ message: 'Conflicto con un registro existente. Revisa los datos e intenta de nuevo.' })
    }
    this.logger.error(error instanceof Error ? error.name : 'Error desconocido')
    return res.status(500).json({ message: 'No pudimos completar la operación.' })
  }
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule)
  app.setGlobalPrefix('api')
  app.enableShutdownHooks()
  app.enableCors({ origin: origins, credentials: true, allowedHeaders: ['Content-Type', 'X-M3-Request'] })
  app.use(helmet(), cookieParser())
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store')
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next()
    if (req.header('X-M3-Request') !== '1' || (req.headers.origin && !origins.includes(req.headers.origin)) || req.headers['sec-fetch-site'] === 'cross-site') {
      return res.status(403).json({ message: 'Origen de la solicitud no autorizado.' })
    }
    next()
  })
  app.useGlobalFilters(new Errors())
  if (!config.production) {
    const docs = new DocumentBuilder().setTitle('M3 Workspace').setVersion('2.0')
      .setDescription('API interna. Inicia sesión desde el navegador. Las escrituras requieren X-M3-Request: 1. Fechas operativas en America/Lima.')
      .addCookieAuth('m3_access', { type: 'apiKey' }, 'm3_access').build()
    SwaggerModule.setup('api/docs', app, () => SwaggerModule.createDocument(app, docs), {
      swaggerOptions: { withCredentials: true, requestInterceptor: (request: { headers: Record<string, string> }) => {
        request.headers['X-M3-Request'] = '1'
        return request
      } },
    })
  }
  await app.listen(config.PORT, config.HOST)
}

void bootstrap()
