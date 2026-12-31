import { Injectable, Logger, Module, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common'
import { Database } from '../common/database'
import { today } from '../common/validation'

@Injectable()
class Reminders implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>
  private readonly logger = new Logger(Reminders.name)
  constructor(private readonly db: Database) {}
  private notify() {
    void this.run().catch(() => this.logger.warn('No se pudieron procesar los vencimientos de innovación.'))
  }
  onModuleInit() {
    this.notify()
    this.timer = setInterval(() => this.notify(), 15 * 60 * 1000)
    this.timer.unref()
  }
  onModuleDestroy() { clearInterval(this.timer) }
  private async run() {
    const from = new Date(today())
    const to = new Date(+from + 86400000)
    const tasks = await this.db.developmentTask.findMany({ where: {
      completedAt: null, dueOn: { gte: from, lte: to }, assignee: { active: true },
    }, select: { id: true, title: true, dueOn: true, assigneeId: true } })
    await this.db.notification.createMany({ skipDuplicates: true, data: tasks.map((task) => ({
      userId: task.assigneeId!, text: `Vencimiento de desarrollo · ${task.title} · ${task.dueOn!.toISOString().slice(0, 10)}`,
      dedupeKey: `innovation-due/${task.id}/${task.assigneeId}/${task.dueOn!.toISOString().slice(0, 10)}`,
    })) })
  }
}

@Module({ providers: [Reminders] })
export class RemindersModule {}
