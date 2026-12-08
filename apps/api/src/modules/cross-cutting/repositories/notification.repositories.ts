import type { EntityManager } from 'typeorm';
import { ulid } from 'ulid';
import type { ITransactionContextFactory } from '../../../common/database/transaction-context.factory.interface';
import { Notification } from '../entities/notification.entity';
import type {
  INotificationStore,
  INotificationWorkerContext,
  IPendingActivity,
} from '../interfaces/notification-persistence.interface';

/** One key for the whole worker: only one instance works at a time. */
const WORKER_LOCK_KEY = 'contractflow.workflow-notifications';

interface PendingRow extends Omit<IPendingActivity, 'occurredAt'> {
  occurredAt: Date | string;
}

/** The worker's reads and writes, on its transaction. */
export class NotificationWorkerContextFactory implements ITransactionContextFactory<INotificationWorkerContext> {
  create(manager: EntityManager): INotificationWorkerContext {
    return {
      tryLock: async () => {
        const [row] = (await manager.query(
          `SELECT pg_try_advisory_xact_lock(hashtext($1)) AS "locked"`,
          [WORKER_LOCK_KEY],
        )) as Array<{ locked: boolean }>;
        return row?.locked === true;
      },

      findPending: async (actions, limit) => {
        if (actions.length === 0) return [];
        const rows = (await manager.query(
          `SELECT a."id", a."contract_id" AS "contractId",
                  a."company_id" AS "companyId",
                  a."actor_user_id" AS "actorCompanyUserId",
                  a."action", a."entity_type" AS "entityType",
                  a."entity_id" AS "entityId", a."workspace", a."summary",
                  a."metadata", a."occurred_at" AS "occurredAt"
             FROM "activity_log" a
             JOIN "notification_worker_state" s ON s."id" = 1
            WHERE a."occurred_at" >= s."started_at"
              AND a."occurred_at" > now() - interval '7 days'
              AND a."action" = ANY($1)
              AND NOT EXISTS (
                SELECT 1 FROM "notification_processed" p
                 WHERE p."activity_id" = a."id")
            ORDER BY a."occurred_at", a."id"
            LIMIT $2`,
          [[...actions], limit],
        )) as PendingRow[];
        return rows.map((row) => ({
          ...row,
          occurredAt: new Date(row.occurredAt),
        }));
      },

      findEarlierActor: async (entry, actions) => {
        const [row] = (await manager.query(
          `SELECT "actor_user_id" AS "companyUserId",
                  "company_id" AS "companyId"
             FROM "activity_log"
            WHERE "contract_id" = $1
              AND "entity_type" = $2
              AND "entity_id" = $3
              AND "action" = ANY($4)
              AND ("occurred_at", "id") < ($5::timestamptz, $6::varchar)
            ORDER BY "occurred_at" DESC, "id" DESC
            LIMIT 1`,
          [
            entry.contractId,
            entry.entityType,
            entry.entityId,
            [...actions],
            entry.occurredAt,
            entry.id,
          ],
        )) as Array<{ companyUserId: string; companyId: string }>;
        return row ?? null;
      },

      insert: async (notifications) => {
        if (notifications.length === 0) return;
        const repository = manager.getRepository(Notification);
        await repository
          .createQueryBuilder()
          .insert()
          .into(Notification)
          .values(
            notifications.map((row) =>
              repository.create({ ...row, id: ulid() }),
            ),
          )
          .orIgnore()
          .execute();
      },

      markProcessed: async (activityIds) => {
        if (activityIds.length === 0) return;
        await manager.query(
          `INSERT INTO "notification_processed" ("activity_id")
           SELECT unnest($1::varchar[])
           ON CONFLICT DO NOTHING`,
          [activityIds],
        );
      },
    };
  }
}

/** A recipient's own notifications. Every query is narrowed to them. */
export class TypeOrmNotificationStore implements INotificationStore {
  constructor(private readonly manager: EntityManager) {}

  private get repository() {
    return this.manager.getRepository(Notification);
  }

  findContractIds: INotificationStore['findContractIds'] = async (
    companyUserId,
  ) => {
    const rows = (await this.manager.query(
      `SELECT DISTINCT "contract_id" AS "contractId" FROM "notification"
        WHERE "recipient_company_user_id" = $1`,
      [companyUserId],
    )) as Array<{ contractId: string }>;
    return rows.map(({ contractId }) => contractId);
  };

  page: INotificationStore['page'] = async (
    companyUserId,
    contractIds,
    options,
  ) => {
    if (contractIds.length === 0) return { items: [], total: 0 };
    const query = this.repository
      .createQueryBuilder('n')
      .where('n.recipientCompanyUserId = :companyUserId', { companyUserId })
      .andWhere('n.contractId IN (:...contractIds)', { contractIds });
    if (options.unread) query.andWhere('n.readAt IS NULL');
    const [items, total] = await query
      .orderBy('n.createdAt', 'DESC')
      .addOrderBy('n.id', 'DESC')
      .skip(options.skip)
      .take(options.take)
      .getManyAndCount();
    return { items, total };
  };

  countUnread: INotificationStore['countUnread'] = async (
    companyUserId,
    contractIds,
  ) => {
    if (contractIds.length === 0) return { unread: 0, needsAction: 0 };
    const [row] = (await this.manager.query(
      `SELECT COUNT(*)::int AS "unread",
              COUNT(*) FILTER (WHERE "needs_action")::int AS "needsAction"
         FROM "notification"
        WHERE "recipient_company_user_id" = $1
          AND "contract_id" = ANY($2)
          AND "read_at" IS NULL`,
      [companyUserId, contractIds],
    )) as Array<{ unread: number; needsAction: number }>;
    return {
      unread: Number(row?.unread ?? 0),
      needsAction: Number(row?.needsAction ?? 0),
    };
  };

  markRead: INotificationStore['markRead'] = async (
    companyUserId,
    notificationId,
  ) => {
    const exists = await this.repository.exists({
      where: { id: notificationId, recipientCompanyUserId: companyUserId },
    });
    if (!exists) return false;
    await this.repository
      .createQueryBuilder()
      .update(Notification)
      .set({ readAt: () => 'now()' })
      .where('id = :notificationId', { notificationId })
      .andWhere('recipient_company_user_id = :companyUserId', {
        companyUserId,
      })
      .andWhere('read_at IS NULL')
      .execute();
    return true;
  };

  markAllRead: INotificationStore['markAllRead'] = async (
    companyUserId,
    contractIds,
  ) => {
    if (contractIds.length === 0) return;
    await this.repository
      .createQueryBuilder()
      .update(Notification)
      .set({ readAt: () => 'now()' })
      .where('recipient_company_user_id = :companyUserId', { companyUserId })
      .andWhere('contract_id IN (:...contractIds)', { contractIds })
      .andWhere('read_at IS NULL')
      .execute();
  };
}
