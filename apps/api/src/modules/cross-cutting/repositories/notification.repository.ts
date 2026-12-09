import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository, SelectQueryBuilder } from 'typeorm';
import { Notification } from '../entities/notification.entity';
import type {
  INotificationInbox,
  INotificationOwner,
  INotificationRecord,
} from '../interfaces/notification-persistence.interface';

/**
 * People's notification inboxes. Every query is narrowed to one person in
 * one company; the service narrows further to the contracts they may see.
 */
@Injectable()
export class NotificationRepository implements INotificationInbox {
  constructor(
    @InjectRepository(Notification)
    private readonly notifications: Repository<Notification>,
  ) {}

  async contractIds(
    owner: INotificationOwner,
    unreadOnly: boolean,
  ): Promise<string[]> {
    const query = this.owned(owner)
      .select('notification.contractId', 'contractId')
      .distinct(true);
    if (unreadOnly) query.andWhere('notification.readAt IS NULL');
    const rows = await query.getRawMany<{ contractId: string }>();
    return rows.map(({ contractId }) => contractId);
  }

  async page(
    owner: INotificationOwner,
    contractIds: string[],
    options: { unreadOnly: boolean; skip: number; take: number },
  ): Promise<{ items: INotificationRecord[]; total: number }> {
    if (contractIds.length === 0) return { items: [], total: 0 };
    const query = this.owned(owner, contractIds)
      .orderBy('notification.createdAt', 'DESC')
      .addOrderBy('notification.id', 'DESC')
      .skip(options.skip)
      .take(options.take);
    if (options.unreadOnly) query.andWhere('notification.readAt IS NULL');
    const [items, total] = await query.getManyAndCount();
    return { items, total };
  }

  countUnread(
    owner: INotificationOwner,
    contractIds: string[],
  ): Promise<number> {
    if (contractIds.length === 0) return Promise.resolve(0);
    return this.owned(owner, contractIds)
      .andWhere('notification.readAt IS NULL')
      .getCount();
  }

  find(
    owner: INotificationOwner,
    id: string,
  ): Promise<INotificationRecord | null> {
    return this.owned(owner)
      .andWhere('notification.id = :id', { id })
      .getOne();
  }

  async markRead(
    owner: INotificationOwner,
    ids: { id?: string; contractIds: string[] },
    readAt: Date,
  ): Promise<number> {
    if (ids.contractIds.length === 0) return 0;
    const query = this.notifications
      .createQueryBuilder()
      .update(Notification)
      .set({ readAt })
      .where('recipient_user_id = :userId', { userId: owner.userId })
      .andWhere('company_id = :companyId', { companyId: owner.companyId })
      .andWhere('contract_id = ANY(:contractIds)', {
        contractIds: ids.contractIds,
      })
      .andWhere('read_at IS NULL');
    if (ids.id) query.andWhere('id = :id', { id: ids.id });
    const result = await query.execute();
    return result.affected ?? 0;
  }

  private owned(
    owner: INotificationOwner,
    contractIds?: string[],
  ): SelectQueryBuilder<Notification> {
    const query = this.notifications
      .createQueryBuilder('notification')
      .where('notification.recipientUserId = :userId', {
        userId: owner.userId,
      })
      .andWhere('notification.companyId = :companyId', {
        companyId: owner.companyId,
      });
    if (contractIds) {
      query.andWhere('notification.contractId = ANY(:contractIds)', {
        contractIds,
      });
    }
    return query;
  }
}
