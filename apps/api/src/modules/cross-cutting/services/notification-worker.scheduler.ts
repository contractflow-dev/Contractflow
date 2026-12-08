import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  NOTIFICATION_BATCH_SIZE,
  NotificationWorkerService,
} from './notification-worker.service';

/**
 * Runs the notification worker every `NOTIFICATIONS_POLL_MS` inside the
 * API process, draining full batches before it waits again. Off under
 * NODE_ENV=test and when NOTIFICATIONS_WORKER_ENABLED is false. Several API
 * instances are safe: the worker's lock lets one work at a time.
 */
@Injectable()
export class NotificationWorkerScheduler
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(NotificationWorkerScheduler.name);
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<void> | null = null;
  private stopped = false;

  constructor(
    private readonly config: ConfigService,
    private readonly worker: NotificationWorkerService,
  ) {}

  onApplicationBootstrap(): void {
    const enabled =
      this.config.get<string>('NODE_ENV') !== 'test' &&
      this.config.get<boolean>('NOTIFICATIONS_WORKER_ENABLED') !== false;
    if (!enabled) return;
    const pollMs = this.config.get<number>('NOTIFICATIONS_POLL_MS', 5000);
    this.timer = setInterval(() => this.tick(), pollMs);
    // Never keeps the process alive on its own.
    this.timer.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    // Lets a batch in flight finish, so its transaction commits.
    await this.running;
  }

  private tick(): void {
    if (this.running || this.stopped) return;
    this.running = this.drain()
      .catch((error: unknown) => {
        this.logger.error(
          `Notification worker failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      })
      .finally(() => {
        this.running = null;
      });
  }

  private async drain(): Promise<void> {
    while (!this.stopped) {
      const handled = await this.worker.runOnce();
      // Another instance has the lock, or nothing is left for now.
      if (handled === null || handled < NOTIFICATION_BATCH_SIZE) return;
    }
  }
}
