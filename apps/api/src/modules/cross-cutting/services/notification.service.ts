import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  IPaginatedResponse,
  NotificationItem,
  NotificationUnreadCount,
  ContractActivityAction,
} from '@contractflow/contracts-schema';
import {
  pageOffset,
  toPaginatedResponse,
} from '../../../common/application/pagination';
import { ContractPortfolioService } from '../../contract/services/contract-portfolio.service';
import {
  NOTIFICATION_INBOX,
  type INotificationInbox,
  type INotificationOwner,
  type INotificationRecord,
} from '../interfaces/notification-persistence.interface';

export interface INotificationListQuery {
  page: number;
  limit: number;
  unread: boolean;
}

/**
 * The signed-in person's notifications in one company. A notification is
 * listed, counted or marked read only while its contract is one the person
 * may still see (decision 6); otherwise it answers as if it didn't exist.
 * Nothing is deleted when access ends, so it comes back if access does.
 */
@Injectable()
export class NotificationService {
  constructor(
    @Inject(NOTIFICATION_INBOX) private readonly inbox: INotificationInbox,
    private readonly portfolio: ContractPortfolioService,
  ) {}

  async list(
    owner: INotificationOwner,
    query: INotificationListQuery,
  ): Promise<IPaginatedResponse<NotificationItem>> {
    const contractIds = await this.visibleContractIds(owner, query.unread);
    const page = await this.inbox.page(owner, contractIds, {
      unreadOnly: query.unread,
      skip: pageOffset(query),
      take: query.limit,
    });
    return toPaginatedResponse(
      { items: page.items.map(toItem), total: page.total },
      query,
    );
  }

  async unreadCount(
    owner: INotificationOwner,
  ): Promise<NotificationUnreadCount> {
    const contractIds = await this.visibleContractIds(owner, true);
    return { count: await this.inbox.countUnread(owner, contractIds) };
  }

  async markRead(owner: INotificationOwner, id: string): Promise<void> {
    const notification = await this.inbox.find(owner, id);
    const visible = notification
      ? await this.visible(owner, [notification.contractId])
      : [];
    if (!notification || visible.length === 0) {
      throw new NotFoundException('Notification was not found.');
    }
    await this.inbox.markRead(owner, { id, contractIds: visible }, new Date());
  }

  async markAllRead(owner: INotificationOwner): Promise<void> {
    const contractIds = await this.visibleContractIds(owner, true);
    await this.inbox.markRead(owner, { contractIds }, new Date());
  }

  private async visibleContractIds(
    owner: INotificationOwner,
    unreadOnly: boolean,
  ): Promise<string[]> {
    return this.visible(owner, await this.inbox.contractIds(owner, unreadOnly));
  }

  /** The contracts among `contractIds` the owner may still see. */
  private async visible(
    owner: INotificationOwner,
    contractIds: string[],
  ): Promise<string[]> {
    if (contractIds.length === 0) return [];
    const contracts = await this.portfolio.findVisible(
      owner.userId,
      owner.companyId,
      contractIds,
    );
    return contracts.map(({ id }) => id);
  }
}

function toItem(record: INotificationRecord): NotificationItem {
  return {
    id: record.id,
    contractId: record.contractId,
    action: record.action as ContractActivityAction,
    workspace: record.workspace,
    entityType: record.entityType,
    entityId: record.entityId,
    title: record.title,
    body: record.body,
    createdAt: record.createdAt.toISOString(),
    readAt: record.readAt ? record.readAt.toISOString() : null,
  };
}
