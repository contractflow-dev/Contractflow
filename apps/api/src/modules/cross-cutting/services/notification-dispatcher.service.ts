import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  isUlid,
  type ContractActivityAction,
} from '@contractflow/contracts-schema';
import {
  ContractNotificationRecipientService,
  type INotificationRecipient,
} from '../../contract/services/contract-notification-recipient.service';
import {
  NOTIFICATION_DISPATCH_UNIT_OF_WORK,
  type INewNotification,
  type INotificationDispatchContext,
  type INotificationDispatchEntry,
  type INotificationDispatchUnitOfWork,
} from '../interfaces/notification-persistence.interface';
import {
  NOTIFIED_ACTIONS,
  type NotificationRecipientRule,
  type NotificationSide,
} from '../notifications/notification-catalogue';

/**
 * A person to notify. `named` people come from the entry itself (an
 * assignee, the person given a role, an earlier actor) rather than from a
 * role the rule names, so they may enter the record's workspace another way.
 */
interface Recipient extends INotificationRecipient {
  named: boolean;
}

/** Entries this recent wait for the next run, in case an earlier one commits late. */
export const SETTLE_MS = 30_000;
/** Entries per run. */
export const BATCH_SIZE = 200;
/** How often expired notifications are deleted. */
const CLEANUP_EVERY_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Decision 9: read notifications go after 90 days, unread ones after 180. */
export const READ_RETENTION_DAYS = 90;
export const UNREAD_RETENTION_DAYS = 180;
const DEFAULT_INTERVAL_MS = 10_000;
const TITLE_MAX = 255;

export interface NotificationDispatchResult {
  /** Activity entries read this run. */
  processed: number;
  /** Notifications created. */
  created: number;
  /** Entries whose notifications failed and were skipped. */
  failed: number;
  /** False when another instance held the lock and this run did nothing. */
  ran: boolean;
}

/**
 * Turns committed activity entries into notifications
 * (docs/NOTIFICATIONS_IMPLEMENTATION.md, "How it works").
 *
 * Each run, in one short transaction: take the lock (one instance at a
 * time), read up to `BATCH_SIZE` entries after the cursor that are at least
 * `SETTLE_MS` old, work out who hears about each from `NOTIFIED_ACTIONS`,
 * insert their notifications (a re-read creates nothing twice) and move the
 * cursor. A failing entry is logged and skipped: the record and its activity
 * entry are already saved, and a notification is a convenience.
 *
 * Runs every `NOTIFICATION_DISPATCH_INTERVAL_MS` (default 10 s; 0 turns it
 * off). It only reads committed rows, so it is the "after commit" step the
 * engineering rules require for notifications.
 */
@Injectable()
export class NotificationDispatcher implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationDispatcher.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private lastCleanupAt = 0;

  constructor(
    @Inject(NOTIFICATION_DISPATCH_UNIT_OF_WORK)
    private readonly unitOfWork: INotificationDispatchUnitOfWork,
    private readonly recipients: ContractNotificationRecipientService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit(): void {
    const interval = Number(
      this.config.get<number>(
        'NOTIFICATION_DISPATCH_INTERVAL_MS',
        DEFAULT_INTERVAL_MS,
      ),
    );
    if (!Number.isFinite(interval) || interval <= 0) return;
    this.timer = setInterval(() => void this.tick(), interval);
    // Never keeps the process alive on its own.
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** One run. Public for tests and for a manual kick. */
  async runOnce(now: Date = new Date()): Promise<NotificationDispatchResult> {
    return this.unitOfWork.execute(async (context) => {
      if (!(await context.tryLock())) {
        return { processed: 0, created: 0, failed: 0, ran: false };
      }
      const cursor = await context.readCursor();
      const entries = await context.readEntries(
        cursor,
        new Date(now.getTime() - SETTLE_MS),
        BATCH_SIZE,
      );
      let created = 0;
      let failed = 0;
      for (const entry of entries) {
        try {
          created += await context.insert(
            await this.notificationsFor(context, entry),
          );
        } catch (error) {
          failed += 1;
          this.logger.error(
            `Skipped notifications for activity entry ${entry.id} (${entry.action}): ${message(error)}`,
          );
        }
      }
      const last = entries.at(-1);
      if (last) await context.saveCursor(last.id);

      if (now.getTime() - this.lastCleanupAt >= CLEANUP_EVERY_MS) {
        await context.deleteExpired(
          new Date(now.getTime() - READ_RETENTION_DAYS * DAY_MS),
          new Date(now.getTime() - UNREAD_RETENTION_DAYS * DAY_MS),
        );
        this.lastCleanupAt = now.getTime();
      }
      return { processed: entries.length, created, failed, ran: true };
    });
  }

  /** The notifications one entry produces; none for actions not in the catalogue. */
  private async notificationsFor(
    context: INotificationDispatchContext,
    entry: INotificationDispatchEntry,
  ): Promise<INewNotification[]> {
    const rule = NOTIFIED_ACTIONS[entry.action as ContractActivityAction];
    // Entries written before ULIDs hold a UUID that names no record.
    if (!rule || !isUlid(entry.entityId)) return [];
    const reference = await this.recipients.contractReference(entry.contractId);
    if (!reference) return [];

    const rules: readonly NotificationRecipientRule[] = Array.isArray(
      rule.recipients,
    )
      ? rule.recipients
      : [rule.recipients as NotificationRecipientRule];
    const people: Recipient[] = [];
    // One rule at a time: earlier-actor reads share the run's transaction.
    for (const recipientRule of rules) {
      people.push(...(await this.resolve(context, recipientRule, entry)));
    }
    const actor = await this.recipients.member(
      entry.contractId,
      entry.actorUserId,
    );
    const title = rule.title(reference, entry).slice(0, TITLE_MAX);
    const seen = new Set<string>();
    const notifications: INewNotification[] = [];
    for (const person of people) {
      // Never the person who acted, under any of their memberships.
      if (
        person.companyUserId === entry.actorUserId ||
        person.userId === actor?.userId ||
        seen.has(person.userId)
      ) {
        continue;
      }
      seen.add(person.userId);
      const workspace =
        person.named && entry.workspace
          ? await this.recipients.openingWorkspace(
              entry.contractId,
              person.companyUserId,
              entry.workspace,
            )
          : entry.workspace;
      notifications.push({
        recipientUserId: person.userId,
        companyId: person.companyId,
        contractId: entry.contractId,
        activityLogId: entry.id,
        action: entry.action,
        workspace,
        title,
        body: entry.summary,
        entityType: entry.entityType,
        entityId: entry.entityId,
      });
    }
    return notifications;
  }

  private async resolve(
    context: INotificationDispatchContext,
    rule: NotificationRecipientRule,
    entry: INotificationDispatchEntry,
  ): Promise<Recipient[]> {
    const listed = (people: INotificationRecipient[]) =>
      people.map((person) => ({ ...person, named: false }));
    switch (rule.kind) {
      case 'roles': {
        const side = rule.side === 'other' ? undefined : rule.side;
        const people = await this.recipients.roleHolders(
          entry.contractId,
          side,
          rule.roles,
        );
        return listed(this.onSide(people, rule.side, entry));
      }
      case 'companyAdmins': {
        if (rule.side !== 'other') {
          return listed(
            await this.recipients.companyAdmins(entry.contractId, rule.side),
          );
        }
        const [client, contractor] = await Promise.all([
          this.recipients.companyAdmins(entry.contractId, 'client'),
          this.recipients.companyAdmins(entry.contractId, 'contractor'),
        ]);
        return listed(
          this.onSide([...client, ...contractor], rule.side, entry),
        );
      }
      case 'target':
        return this.named(
          entry,
          entry.metadata?.[rule.key ?? 'targetCompanyUserId'],
        );
      case 'earlierActor':
        return this.named(
          entry,
          await context.findEarlierActor(entry, rule.actions),
        );
    }
  }

  /** For the `other` side: the people outside the acting company. */
  private onSide(
    people: INotificationRecipient[],
    side: NotificationSide | undefined,
    entry: INotificationDispatchEntry,
  ): INotificationRecipient[] {
    return side === 'other'
      ? people.filter((person) => person.companyId !== entry.companyId)
      : people;
  }

  /** The member an entry names, if still an active member of a party. */
  private async named(
    entry: INotificationDispatchEntry,
    companyUserId: unknown,
  ): Promise<Recipient[]> {
    if (typeof companyUserId !== 'string' || !companyUserId) return [];
    const member = await this.recipients.member(
      entry.contractId,
      companyUserId,
    );
    return member ? [{ ...member, named: true }] : [];
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const result = await this.runOnce();
      if (result.failed > 0 || result.created > 0) {
        this.logger.log(
          `Read ${result.processed} activity entries, created ${result.created} notifications, skipped ${result.failed}.`,
        );
      }
    } catch (error) {
      this.logger.error(`Notification dispatch failed: ${message(error)}`);
    } finally {
      this.running = false;
    }
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
