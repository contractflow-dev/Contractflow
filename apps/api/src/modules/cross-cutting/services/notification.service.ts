import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  ECompanyRole,
  type IPaginatedResponse,
  type NotificationUnreadCount,
  type WorkflowNotification,
} from '@contractflow/contracts-schema';
import {
  pageOffset,
  toPaginatedResponse,
} from '../../../common/application/pagination';
import type { IPageQuery } from '../../../common/application/pagination.interface';
import { ContractRecipientsService } from '../../contract/services/contract-recipients.service';
import { CompanyScopeService } from '../../identity/services/company/company-scope.service';
import type { Notification } from '../entities/notification.entity';
import {
  NOTIFICATION_STORE,
  type INotificationStore,
} from '../interfaces/notification-persistence.interface';

export interface NotificationCaller {
  userId: string;
  companyId: string;
}

/**
 * The signed-in member's own notifications in the header company. A
 * notification on a contract they no longer oversee is hidden, since its link
 * would no longer open: a Company Administrator oversees every contract their
 * company is a party to (a second approval reaches them without a role);
 * anyone else, those they hold an active role on.
 */
@Injectable()
export class NotificationService {
  constructor(
    @Inject(NOTIFICATION_STORE) private readonly store: INotificationStore,
    private readonly companyScope: CompanyScopeService,
    private readonly contracts: ContractRecipientsService,
  ) {}

  async list(
    caller: NotificationCaller,
    query: IPageQuery & { unread?: boolean },
  ): Promise<IPaginatedResponse<WorkflowNotification>> {
    const { companyUserId, contractIds } = await this.reader(caller);
    const page = await this.store.page(companyUserId, contractIds, {
      unread: query.unread === true,
      skip: pageOffset(query),
      take: query.limit,
    });
    return toPaginatedResponse(
      { items: page.items.map(toResponse), total: page.total },
      query,
    );
  }

  async unreadCount(
    caller: NotificationCaller,
  ): Promise<NotificationUnreadCount> {
    const { companyUserId, contractIds } = await this.reader(caller);
    return this.store.countUnread(companyUserId, contractIds);
  }

  async markRead(
    caller: NotificationCaller,
    notificationId: string,
  ): Promise<void> {
    const { companyUserId } = await this.reader(caller);
    if (!(await this.store.markRead(companyUserId, notificationId))) {
      throw new NotFoundException('Notification was not found.');
    }
  }

  async markAllRead(caller: NotificationCaller): Promise<void> {
    const { companyUserId, contractIds } = await this.reader(caller);
    await this.store.markAllRead(companyUserId, contractIds);
  }

  /** The caller's membership, and the contracts whose notifications show. */
  private async reader(caller: NotificationCaller) {
    const { membership } = await this.companyScope.contextForUser(
      caller.userId,
      caller.companyId,
    );
    const contractIds = await this.contracts.findVisibleContracts(
      {
        companyUserId: membership.id,
        companyId: membership.companyId,
        isCompanyAdmin: membership.companyRole === ECompanyRole.COMPANY_ADMIN,
      },
      await this.store.findContractIds(membership.id),
    );
    return { companyUserId: membership.id, contractIds };
  }
}

function toResponse(notification: Notification): WorkflowNotification {
  return {
    id: notification.id,
    contractId: notification.contractId,
    contractReference: notification.contractReference,
    action: notification.action,
    title: notification.title,
    body: notification.body,
    needsAction: notification.needsAction,
    subject: notification.subject,
    readAt: notification.readAt
      ? new Date(notification.readAt).toISOString()
      : null,
    createdAt: new Date(notification.createdAt).toISOString(),
  };
}
