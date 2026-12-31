import { Global, Injectable, Module, type OnModuleDestroy } from '@nestjs/common'
import { PrismaClient } from '@prisma/client'

@Injectable()
export class Database extends PrismaClient implements OnModuleDestroy {
  onModuleDestroy() { return this.$disconnect() }
}

@Global()
@Module({ providers: [Database], exports: [Database] })
export class DatabaseModule {}
