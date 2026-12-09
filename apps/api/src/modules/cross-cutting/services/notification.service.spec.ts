import { NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContractPortfolioService } from '../../contract/services/contract-portfolio.service';
import type {
  INotificationInbox,
  INotificationRecord,
} from '../interfaces/notification-persistence.interface';
import { NotificationService } from './notification.service';

const owner = { userId: 'U1', companyId: 'K1' };
const record = (
  id: string,
  contractId: string,
  readAt: Date | null = null,
): INotificationRecord => ({
  id,
  recipientUserId: owner.userId,
  companyId: owner.companyId,
  contractId,
  activityLogId: `E-${id}`,
  action: 'milestone.submitted',
  workspace: 'project',
  title: 'CTR-1: A milestone is waiting for your approval',
  body: 'Submitted milestone Foundations for approval.',
  entityType: 'milestone',
  entityId: 'R1',
  readAt,
  createdAt: new Date('2026-12-09T10:00:00.000Z'),
});

describe('NotificationService', () => {
  let inbox: {
    contractIds: ReturnType<typeof vi.fn>;
    page: ReturnType<typeof vi.fn>;
    countUnread: ReturnType<typeof vi.fn>;
    find: ReturnType<typeof vi.fn>;
    markRead: ReturnType<typeof vi.fn>;
  };
  let portfolio: { findVisible: ReturnType<typeof vi.fn> };
  let service: NotificationService;

  beforeEach(() => {
    inbox = {
      contractIds: vi.fn().mockResolvedValue(['C1', 'C2']),
      page: vi
        .fn()
        .mockResolvedValue({ items: [record('N1', 'C1')], total: 1 }),
      countUnread: vi.fn().mockResolvedValue(3),
      find: vi.fn(),
      markRead: vi.fn().mockResolvedValue(1),
    };
    // The owner may still see C1, but no longer C2.
    portfolio = {
      findVisible: vi.fn(async (_u: string, _c: string, ids: string[]) =>
        ids.filter((id) => id === 'C1').map((id) => ({ id })),
      ),
    };
    service = new NotificationService(
      inbox as unknown as INotificationInbox,
      portfolio as unknown as ContractPortfolioService,
    );
  });

  it('lists only notifications on contracts the reader can still see', async () => {
    const page = await service.list(owner, {
      page: 2,
      limit: 10,
      unread: true,
    });

    expect(inbox.contractIds).toHaveBeenCalledWith(owner, true);
    expect(portfolio.findVisible).toHaveBeenCalledWith('U1', 'K1', [
      'C1',
      'C2',
    ]);
    expect(inbox.page).toHaveBeenCalledWith(owner, ['C1'], {
      unreadOnly: true,
      skip: 10,
      take: 10,
    });
    expect(page).toEqual({
      data: [
        {
          id: 'N1',
          contractId: 'C1',
          action: 'milestone.submitted',
          workspace: 'project',
          entityType: 'milestone',
          entityId: 'R1',
          title: 'CTR-1: A milestone is waiting for your approval',
          body: 'Submitted milestone Foundations for approval.',
          createdAt: '2026-12-09T10:00:00.000Z',
          readAt: null,
        },
      ],
      meta: {
        totalItems: 1,
        itemCount: 1,
        itemsPerPage: 10,
        totalPages: 1,
        currentPage: 2,
      },
    });
  });

  it("doesn't ask about contracts when the reader has no notifications", async () => {
    inbox.contractIds.mockResolvedValue([]);
    await expect(service.unreadCount(owner)).resolves.toEqual({ count: 3 });
    expect(portfolio.findVisible).not.toHaveBeenCalled();
    expect(inbox.countUnread).toHaveBeenCalledWith(owner, []);
  });

  it('counts unread notifications on visible contracts only', async () => {
    await service.unreadCount(owner);
    expect(inbox.countUnread).toHaveBeenCalledWith(owner, ['C1']);
  });

  it("marks one of the reader's visible notifications read", async () => {
    inbox.find.mockResolvedValue(record('N1', 'C1'));
    await service.markRead(owner, 'N1');
    expect(inbox.find).toHaveBeenCalledWith(owner, 'N1');
    expect(inbox.markRead).toHaveBeenCalledWith(
      owner,
      { id: 'N1', contractIds: ['C1'] },
      expect.any(Date),
    );
  });

  it("answers 404 for a notification that is missing, someone else's, or on a contract the reader can no longer see", async () => {
    inbox.find.mockResolvedValue(null);
    await expect(service.markRead(owner, 'N9')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    inbox.find.mockResolvedValue(record('N2', 'C2'));
    await expect(service.markRead(owner, 'N2')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(inbox.markRead).not.toHaveBeenCalled();
  });

  it('marks all visible unread notifications read', async () => {
    await service.markAllRead(owner);
    expect(inbox.contractIds).toHaveBeenCalledWith(owner, true);
    expect(inbox.markRead).toHaveBeenCalledWith(
      owner,
      { contractIds: ['C1'] },
      expect.any(Date),
    );
  });
});
