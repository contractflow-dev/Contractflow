import type { IPersistencePage } from '../../../common/application/pagination.interface';
import type { IUnitOfWork } from '../../../common/application/unit-of-work.interface';
import type { Notification } from '../entities/notification.entity';

export const NOTIFICATION_WORKER_UNIT_OF_WORK = Symbol(
  'NOTIFICATION_WORKER_UNIT_OF_WORK',
);
export const NOTIFICATION_STORE = Symbol('NOTIFICATION_STORE');

/** An activity entry still to be turned into notifications. */
export interface IPendingActivity {
  id: string;
  contractId: string;
  companyId: string;
  /** The acting membership (`company_user`). */
  actorCompanyUserId: string;
  action: string;
  entityType: string;
  entityId: string;
  workspace: 'project' | 'hse' | 'finance' | null;
  summary: string;
  metadata: Record<string, unknown> | null;
  occurredAt: Date;
}

export type INewNotification = Pick<
  Notification,
  | 'companyId'
  | 'recipientCompanyUserId'
  | 'contractId'
  | 'contractReference'
  | 'sourceActivityId'
  | 'action'
  | 'title'
  | 'body'
  | 'needsAction'
  | 'subject'
>;

/** The worker's operations, all on one transaction. */
export interface INotificationWorkerContext {
  /**
   * Takes the worker's transaction-scoped lock; false when another
   * instance holds it, so only one instance works at a time.
   */
  tryLock(): Promise<boolean>;
  /**
   * Activity entries with these actions that have no notifications yet,
   * oldest first: since notifications started, and from the last week only.
   */
  findPending(
    actions: readonly string[],
    limit: number,
  ): Promise<IPendingActivity[]>;
  /** Who did the latest of `actions` on the same record before `entry`. */
  findEarlierActor(
    entry: IPendingActivity,
    actions: readonly string[],
  ): Promise<{ companyUserId: string; companyId: string } | null>;
  /** Adds notifications; one that already exists is left as it is. */
  insert(notifications: INewNotification[]): Promise<void>;
  markProcessed(activityIds: string[]): Promise<void>;
}

export type INotificationWorkerUnitOfWork =
  IUnitOfWork<INotificationWorkerContext>;

/** A recipient's own notifications. Every call names the recipient. */
export interface INotificationStore {
  /** The contracts the recipient has notifications on. */
  findContractIds(companyUserId: string): Promise<string[]>;
  page(
    companyUserId: string,
    contractIds: string[],
    options: { unread: boolean; skip: number; take: number },
  ): Promise<IPersistencePage<Notification>>;
  countUnread(
    companyUserId: string,
    contractIds: string[],
  ): Promise<{ unread: number; needsAction: number }>;
  /** False when it isn't the recipient's notification. */
  markRead(companyUserId: string, notificationId: string): Promise<boolean>;
  markAllRead(companyUserId: string, contractIds: string[]): Promise<void>;
}
