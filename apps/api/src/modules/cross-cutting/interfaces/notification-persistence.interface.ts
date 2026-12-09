import type { AssignableContractWorkspace } from '@contractflow/contracts-schema';
import type { IUnitOfWork } from '../../../common/application/unit-of-work.interface';
import type { IPersistencePage } from '../../../common/application/pagination.interface';
import type { INotificationEntity } from './notification.interface';

export const NOTIFICATION_DISPATCH_UNIT_OF_WORK = Symbol(
  'NOTIFICATION_DISPATCH_UNIT_OF_WORK',
);
export const NOTIFICATION_INBOX = Symbol('NOTIFICATION_INBOX');

/** What the dispatcher reads of an activity entry. */
export interface INotificationDispatchEntry {
  id: string;
  contractId: string;
  /** The acting company. */
  companyId: string;
  /** The acting `company_user.id`. */
  actorUserId: string;
  action: string;
  entityType: string;
  entityId: string;
  workspace: AssignableContractWorkspace | null;
  summary: string;
  changes: Record<string, unknown>;
  metadata: Record<string, unknown>;
}

export type INewNotification = Omit<INotificationEntity, 'readAt'>;

/**
 * One dispatcher run, in one short transaction: the lock, the cursor, the
 * new notifications and the cursor's move commit together.
 */
export interface INotificationDispatchContext {
  /** Takes the run's lock; false while another instance holds it. */
  tryLock(): Promise<boolean>;
  /** The last activity entry already processed; null before the first. */
  readCursor(): Promise<string | null>;
  /** Entries after `cursor`, oldest first, written before `writtenBefore`. */
  readEntries(
    cursor: string | null,
    writtenBefore: Date,
    limit: number,
  ): Promise<INotificationDispatchEntry[]>;
  /**
   * Inserts the notifications, skipping any that already exist. On a
   * database error nothing of this call is kept and the error is rethrown;
   * the rest of the run continues.
   */
  insert(notifications: INewNotification[]): Promise<number>;
  /**
   * The member (`company_user.id`) who last did one of `actions` to the
   * entry's record, before the entry; null if no one did. Like `insert`, a
   * database error keeps the run going.
   */
  findEarlierActor(
    entry: INotificationDispatchEntry,
    actions: readonly string[],
  ): Promise<string | null>;
  saveCursor(activityLogId: string): Promise<void>;
  /** Deletes read notifications before `readBefore` and unread ones before `unreadBefore`. */
  deleteExpired(readBefore: Date, unreadBefore: Date): Promise<number>;
}

export type INotificationDispatchUnitOfWork =
  IUnitOfWork<INotificationDispatchContext>;

/** Whose inbox: a person, in one of their companies. */
export interface INotificationOwner {
  userId: string;
  companyId: string;
}

export interface INotificationRecord extends INotificationEntity {
  id: string;
  createdAt: Date;
}

/** One person's notifications. Every read and write is limited to `owner`. */
export interface INotificationInbox {
  /** The contracts the owner has notifications on (unread ones only, if asked). */
  contractIds(
    owner: INotificationOwner,
    unreadOnly: boolean,
  ): Promise<string[]>;
  /** A page among `contractIds`, newest first. */
  page(
    owner: INotificationOwner,
    contractIds: string[],
    options: { unreadOnly: boolean; skip: number; take: number },
  ): Promise<IPersistencePage<INotificationRecord>>;
  countUnread(
    owner: INotificationOwner,
    contractIds: string[],
  ): Promise<number>;
  find(
    owner: INotificationOwner,
    id: string,
  ): Promise<INotificationRecord | null>;
  /** Marks unread ones read at `readAt`; already read ones keep their time. */
  markRead(
    owner: INotificationOwner,
    ids: { id?: string; contractIds: string[] },
    readAt: Date,
  ): Promise<number>;
}
