import type { EntityManager } from 'typeorm';
import { ulid } from 'ulid';
import type { ITransactionContextFactory } from '../../../common/database/transaction-context.factory.interface';
import { ActivityLog } from '../entities/activity-log.entity';
import { NotificationDispatchState } from '../entities/notification-dispatch-state.entity';
import { Notification } from '../entities/notification.entity';
import type {
  INewNotification,
  INotificationDispatchContext,
  INotificationDispatchEntry,
} from '../interfaces/notification-persistence.interface';

/** Arbitrary, fixed: the advisory lock only the dispatcher takes. */
const DISPATCH_LOCK_KEY = 4_820_251_209;
const STATE_ID = 1;

/**
 * The dispatcher's transaction. The advisory lock is transaction-scoped, so
 * it is released when the run commits or rolls back.
 */
export class NotificationDispatchContextFactory implements ITransactionContextFactory<INotificationDispatchContext> {
  create(manager: EntityManager): INotificationDispatchContext {
    const state = manager.getRepository(NotificationDispatchState);
    let savepoint = 0;
    return {
      tryLock: async () => {
        const [row] = (await manager.query(
          'SELECT pg_try_advisory_xact_lock($1::bigint) AS locked',
          [DISPATCH_LOCK_KEY],
        )) as Array<{ locked: boolean }>;
        return row?.locked === true;
      },

      readCursor: async () => {
        const row = await state.findOne({
          where: { id: STATE_ID },
          lock: { mode: 'pessimistic_write' },
        });
        return row?.lastActivityLogId ?? null;
      },

      readEntries: async (cursor, writtenBefore, limit) => {
        const query = manager
          .getRepository(ActivityLog)
          .createQueryBuilder('entry')
          .where('entry.createdAt < :writtenBefore', { writtenBefore })
          .orderBy('entry.id', 'ASC')
          .limit(limit);
        if (cursor) query.andWhere('entry.id > :cursor', { cursor });
        const rows = await query.getMany();
        return rows.map((row): INotificationDispatchEntry => ({
          id: row.id,
          contractId: row.contractId,
          companyId: row.companyId,
          actorUserId: row.actorUserId,
          action: row.action,
          entityType: row.entityType,
          entityId: row.entityId,
          workspace: row.workspace,
          summary: row.summary,
          changes: row.changes ?? {},
          metadata: row.metadata ?? {},
        }));
      },

      insert: async (notifications: INewNotification[]) => {
        if (notifications.length === 0) return 0;
        // A savepoint keeps one entry's failure from aborting the run.
        savepoint += 1;
        const name = `notification_insert_${savepoint}`;
        await manager.query(`SAVEPOINT ${name}`);
        try {
          const result = await manager
            .createQueryBuilder()
            .insert()
            .into(Notification)
            .values(
              notifications.map((notification) => ({
                ...notification,
                id: ulid(),
              })),
            )
            .orIgnore()
            .returning(['id'])
            .execute();
          await manager.query(`RELEASE SAVEPOINT ${name}`);
          // Rows skipped as already there return nothing.
          return Array.isArray(result.raw) ? result.raw.length : 0;
        } catch (error) {
          await manager.query(`ROLLBACK TO SAVEPOINT ${name}`);
          throw error;
        }
      },

      findEarlierActor: async (entry, actions) => {
        if (actions.length === 0) return null;
        savepoint += 1;
        const name = `notification_read_${savepoint}`;
        await manager.query(`SAVEPOINT ${name}`);
        try {
          const row = await manager
            .getRepository(ActivityLog)
            .createQueryBuilder('earlier')
            .select('earlier.actorUserId', 'actorUserId')
            .where('earlier.contractId = :contractId', {
              contractId: entry.contractId,
            })
            .andWhere('earlier.entityId = :entityId', {
              entityId: entry.entityId,
            })
            .andWhere('earlier.action IN (:...actions)', {
              actions: [...actions],
            })
            .andWhere('earlier.id < :id', { id: entry.id })
            .orderBy('earlier.id', 'DESC')
            .limit(1)
            .getRawOne<{ actorUserId: string }>();
          await manager.query(`RELEASE SAVEPOINT ${name}`);
          return row?.actorUserId ?? null;
        } catch (error) {
          await manager.query(`ROLLBACK TO SAVEPOINT ${name}`);
          throw error;
        }
      },

      saveCursor: async (activityLogId) => {
        await state.update(
          { id: STATE_ID },
          { lastActivityLogId: activityLogId },
        );
      },

      deleteExpired: async (readBefore, unreadBefore) => {
        const result = await manager
          .getRepository(Notification)
          .createQueryBuilder()
          .delete()
          .where(
            '("read_at" IS NOT NULL AND "created_at" < :readBefore) OR ("read_at" IS NULL AND "created_at" < :unreadBefore)',
            { readBefore, unreadBefore },
          )
          .execute();
        return result.affected ?? 0;
      },
    };
  }
}
