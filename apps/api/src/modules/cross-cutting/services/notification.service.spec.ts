import { NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { ContractRecipientsService } from '../../contract/services/contract-recipients.service';
import type { CompanyScopeService } from '../../identity/services/company/company-scope.service';
import type { INotificationStore } from '../interfaces/notification-persistence.interface';
import { NotificationService } from './notification.service';

const caller = { userId: 'user-1', companyId: 'company-1' };

describe('NotificationService', () => {
  let store: Record<keyof INotificationStore, Mock>;
  let contracts: { findVisibleContracts: Mock };
  let service: NotificationService;
  let companyRole: string;

  beforeEach(() => {
    companyRole = 'Member';
    store = {
      findContractIds: vi.fn().mockResolvedValue(['c-1', 'c-revoked']),
      page: vi.fn().mockResolvedValue({
        items: [
          {
            id: 'n-1',
            contractId: 'c-1',
            contractReference: 'CF-001',
            action: 'milestone.submitted',
            title: 'Milestone submitted for your review',
            body: 'CF-001 · Submitted.',
            needsAction: true,
            subject: { type: 'milestone', id: 'm-1' },
            readAt: null,
            createdAt: new Date('2026-12-08T10:00:00Z'),
          },
        ],
        total: 1,
      }),
      countUnread: vi.fn().mockResolvedValue({ unread: 1, needsAction: 1 }),
      markRead: vi.fn().mockResolvedValue(true),
      markAllRead: vi.fn().mockResolvedValue(undefined),
    };
    contracts = {
      // The member no longer holds a role on "c-revoked".
      findVisibleContracts: vi.fn().mockResolvedValue(['c-1']),
    };
    service = new NotificationService(
      store as unknown as INotificationStore,
      {
        contextForUser: vi.fn(async () => ({
          companyId: 'company-1',
          membership: { id: 'member-1', companyId: 'company-1', companyRole },
        })),
      } as unknown as CompanyScopeService,
      contracts as unknown as ContractRecipientsService,
    );
  });

  it('lists the member’s own notifications on contracts they still hold a role on', async () => {
    const page = await service.list(caller, {
      page: 1,
      limit: 20,
      unread: true,
    });
    expect(contracts.findVisibleContracts).toHaveBeenCalledWith(
      {
        companyUserId: 'member-1',
        companyId: 'company-1',
        isCompanyAdmin: false,
      },
      ['c-1', 'c-revoked'],
    );
    expect(store.page).toHaveBeenCalledWith('member-1', ['c-1'], {
      unread: true,
      skip: 0,
      take: 20,
    });
    expect(page.data[0]).toEqual({
      id: 'n-1',
      contractId: 'c-1',
      contractReference: 'CF-001',
      action: 'milestone.submitted',
      title: 'Milestone submitted for your review',
      body: 'CF-001 · Submitted.',
      needsAction: true,
      subject: { type: 'milestone', id: 'm-1' },
      readAt: null,
      createdAt: '2026-12-08T10:00:00.000Z',
    });
  });

  it('lets a Company Administrator see what reached them without a role', async () => {
    companyRole = 'Company Administrator';
    await service.unreadCount(caller);
    expect(contracts.findVisibleContracts).toHaveBeenCalledWith(
      expect.objectContaining({ isCompanyAdmin: true }),
      ['c-1', 'c-revoked'],
    );
  });

  it('counts only what the list would show', async () => {
    await expect(service.unreadCount(caller)).resolves.toEqual({
      unread: 1,
      needsAction: 1,
    });
    expect(store.countUnread).toHaveBeenCalledWith('member-1', ['c-1']);
  });

  it('answers 404 for someone else’s notification', async () => {
    store.markRead.mockResolvedValue(false);
    await expect(service.markRead(caller, 'n-other')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('marks all of the member’s visible notifications read', async () => {
    await service.markAllRead(caller);
    expect(store.markAllRead).toHaveBeenCalledWith('member-1', ['c-1']);
  });
});
