import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EClientContractRole,
  EContractorContractRole,
} from '@contractflow/contracts-schema';
import type { ContractNotificationRecipientService } from '../../contract/services/contract-notification-recipient.service';
import type {
  INotificationDispatchContext,
  INotificationDispatchEntry,
} from '../interfaces/notification-persistence.interface';
import {
  BATCH_SIZE,
  NotificationDispatcher,
  READ_RETENTION_DAYS,
  SETTLE_MS,
  UNREAD_RETENTION_DAYS,
} from './notification-dispatcher.service';

const CONTRACT = '01J0000000000000000000C001';
const CLIENT = '01J0000000000000000000K001';
const BUILDER = '01J0000000000000000000K002';
// Members (company_user ids) and their people (app_user ids).
const LEAD = { userId: 'U-LEAD', companyId: BUILDER, companyUserId: 'M-LEAD' };
const PM = { userId: 'U-PM', companyId: CLIENT, companyUserId: 'M-PM' };
const PM2 = { userId: 'U-PM2', companyId: CLIENT, companyUserId: 'M-PM2' };

let sequence = 0;
const entry = (
  overrides: Partial<INotificationDispatchEntry> = {},
): INotificationDispatchEntry => {
  sequence += 1;
  return {
    id: `01J000000000000000000E${String(sequence).padStart(4, '0')}`,
    contractId: CONTRACT,
    companyId: BUILDER,
    actorUserId: LEAD.companyUserId,
    action: 'milestone.submitted',
    entityType: 'milestone',
    entityId: '01J0000000000000000000R001',
    workspace: 'project',
    summary: 'Submitted milestone Foundations for approval.',
    changes: {},
    metadata: {},
    ...overrides,
  };
};

describe('NotificationDispatcher', () => {
  let context: {
    [K in keyof INotificationDispatchContext]: ReturnType<typeof vi.fn>;
  };
  let recipients: {
    contractReference: ReturnType<typeof vi.fn>;
    roleHolders: ReturnType<typeof vi.fn>;
    companyAdmins: ReturnType<typeof vi.fn>;
    member: ReturnType<typeof vi.fn>;
    openingWorkspace: ReturnType<typeof vi.fn>;
  };
  let dispatcher: NotificationDispatcher;
  const now = new Date('2026-12-09T12:00:00.000Z');

  beforeEach(() => {
    context = {
      tryLock: vi.fn().mockResolvedValue(true),
      readCursor: vi.fn().mockResolvedValue('01J000000000000000000E0000'),
      readEntries: vi.fn().mockResolvedValue([]),
      insert: vi.fn(async (rows: unknown[]) => rows.length),
      findEarlierActor: vi.fn().mockResolvedValue(null),
      saveCursor: vi.fn(),
      deleteExpired: vi.fn().mockResolvedValue(0),
    };
    recipients = {
      contractReference: vi.fn().mockResolvedValue('CTR-014'),
      roleHolders: vi.fn().mockResolvedValue([PM]),
      companyAdmins: vi.fn().mockResolvedValue([]),
      member: vi.fn(
        async (_contractId: string, companyUserId: string) =>
          [LEAD, PM, PM2].find((m) => m.companyUserId === companyUserId) ??
          null,
      ),
      openingWorkspace: vi.fn(
        async (_contract: string, _member: string, workspace: string) =>
          workspace,
      ),
    };
    dispatcher = new NotificationDispatcher(
      { execute: (operation) => operation(context as never) },
      recipients as unknown as ContractNotificationRecipientService,
      { get: () => 0 } as unknown as ConfigService,
    );
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does nothing while another instance holds the lock', async () => {
    context.tryLock.mockResolvedValue(false);
    await expect(dispatcher.runOnce(now)).resolves.toEqual({
      processed: 0,
      created: 0,
      failed: 0,
      ran: false,
    });
    expect(context.readCursor).not.toHaveBeenCalled();
    expect(context.saveCursor).not.toHaveBeenCalled();
  });

  it('reads settled entries after the cursor and moves the cursor to the last one', async () => {
    const first = entry();
    const last = entry({ action: 'milestone.created' });
    context.readEntries.mockResolvedValue([first, last]);

    const result = await dispatcher.runOnce(now);

    expect(context.readEntries).toHaveBeenCalledWith(
      '01J000000000000000000E0000',
      new Date(now.getTime() - SETTLE_MS),
      BATCH_SIZE,
    );
    expect(context.saveCursor).toHaveBeenCalledWith(last.id);
    expect(result).toEqual({ processed: 2, created: 1, failed: 0, ran: true });
  });

  it('leaves the cursor where it is when there is nothing new', async () => {
    await dispatcher.runOnce(now);
    expect(context.saveCursor).not.toHaveBeenCalled();
  });

  it("tells the client's Project Manager about a submission, with fixed wording", async () => {
    const submitted = entry();
    context.readEntries.mockResolvedValue([submitted]);

    await dispatcher.runOnce(now);

    expect(recipients.roleHolders).toHaveBeenCalledWith(CONTRACT, 'client', [
      EClientContractRole.CLIENT_PROJECT_MANAGER,
    ]);
    expect(context.insert).toHaveBeenCalledWith([
      {
        recipientUserId: PM.userId,
        companyId: CLIENT,
        contractId: CONTRACT,
        activityLogId: submitted.id,
        action: 'milestone.submitted',
        workspace: 'project',
        title: 'CTR-014: A milestone is waiting for your approval',
        body: submitted.summary,
        entityType: 'milestone',
        entityId: submitted.entityId,
      },
    ]);
  });

  it('sends a decision back to the contractor', async () => {
    recipients.roleHolders.mockResolvedValue([LEAD]);
    context.readEntries.mockResolvedValue([
      entry({
        action: 'milestone.rejected',
        companyId: CLIENT,
        actorUserId: PM.companyUserId,
      }),
    ]);

    await dispatcher.runOnce(now);

    expect(recipients.roleHolders).toHaveBeenCalledWith(
      CONTRACT,
      'contractor',
      [EContractorContractRole.CONTRACTOR_PROJECT_LEAD],
    );
    expect(context.insert.mock.calls[0][0]).toEqual([
      expect.objectContaining({
        recipientUserId: LEAD.userId,
        companyId: BUILDER,
        title: 'CTR-014: A milestone was rejected',
      }),
    ]);
  });

  it('never notifies the person who acted, even through another membership, and notifies each person once', async () => {
    const leadAsClient = {
      ...LEAD,
      companyId: CLIENT,
      companyUserId: 'M-LEAD-2',
    };
    recipients.roleHolders.mockResolvedValue([
      LEAD,
      leadAsClient,
      PM,
      { ...PM, companyUserId: 'M-PM-AGAIN' },
      PM2,
    ]);
    context.readEntries.mockResolvedValue([
      entry({ action: 'contract.status_transitioned', entityType: 'contract' }),
    ]);

    await dispatcher.runOnce(now);

    // Everyone with a role, on both sides.
    expect(recipients.roleHolders).toHaveBeenCalledWith(
      CONTRACT,
      undefined,
      undefined,
    );
    expect(
      context.insert.mock.calls[0][0].map(
        (row: { recipientUserId: string }) => row.recipientUserId,
      ),
    ).toEqual([PM.userId, PM2.userId]);
  });

  it('tells the person given a role, and only them', async () => {
    context.readEntries.mockResolvedValue([
      entry({
        action: 'contract.role_assigned',
        companyId: CLIENT,
        actorUserId: PM.companyUserId,
        entityType: 'contract_role_assignment',
        workspace: null,
        metadata: { targetCompanyUserId: PM2.companyUserId },
      }),
    ]);

    await dispatcher.runOnce(now);

    expect(recipients.roleHolders).not.toHaveBeenCalled();
    expect(context.insert.mock.calls[0][0]).toEqual([
      expect.objectContaining({
        recipientUserId: PM2.userId,
        title: 'You have a new role on CTR-014',
        workspace: null,
      }),
    ]);
  });

  it('asks for the client Company Administrators for a second approval', async () => {
    recipients.companyAdmins.mockResolvedValue([PM2]);
    context.readEntries.mockResolvedValue([
      entry({
        action: 'variation.second_approval_requested',
        entityType: 'variation',
        companyId: CLIENT,
        actorUserId: PM.companyUserId,
      }),
    ]);

    await dispatcher.runOnce(now);

    expect(recipients.companyAdmins).toHaveBeenCalledWith(CONTRACT, 'client');
    expect(context.insert.mock.calls[0][0]).toEqual([
      expect.objectContaining({ recipientUserId: PM2.userId }),
    ]);
  });

  it('tells contractor finance and the recorder that a payment was approved', async () => {
    const RECORDER = {
      userId: 'U-REC',
      companyId: CLIENT,
      companyUserId: 'M-REC',
    };
    const FINANCE = {
      userId: 'U-FIN',
      companyId: BUILDER,
      companyUserId: 'M-FIN',
    };
    recipients.roleHolders.mockResolvedValue([FINANCE]);
    recipients.member.mockImplementation(async (_c: string, id: string) =>
      id === RECORDER.companyUserId
        ? RECORDER
        : id === PM.companyUserId
          ? PM
          : null,
    );
    context.findEarlierActor.mockResolvedValue(RECORDER.companyUserId);
    const approved = entry({
      action: 'payment.approved',
      entityType: 'payment',
      workspace: 'finance',
      companyId: CLIENT,
      actorUserId: PM.companyUserId,
    });
    context.readEntries.mockResolvedValue([approved]);

    await dispatcher.runOnce(now);

    expect(recipients.roleHolders).toHaveBeenCalledWith(
      CONTRACT,
      'contractor',
      [
        EContractorContractRole.FINANCE_OFFICER,
        EContractorContractRole.FINANCE_DIRECTOR,
      ],
    );
    expect(context.findEarlierActor).toHaveBeenCalledWith(approved, [
      'payment.recorded',
    ]);
    const rows = context.insert.mock.calls[0][0] as Array<{
      recipientUserId: string;
      title: string;
    }>;
    expect(rows.map(({ recipientUserId }) => recipientUserId)).toEqual([
      FINANCE.userId,
      RECORDER.userId,
    ]);
    expect(rows[0].title).toBe('CTR-014: A payment was approved');
  });

  it('opens an HSE record in the Project workspace for an assignee on site staff', async () => {
    const SUPERVISOR = {
      userId: 'U-SUP',
      companyId: BUILDER,
      companyUserId: 'M-SUP',
    };
    const HSE = { userId: 'U-HSE', companyId: BUILDER, companyUserId: 'M-HSE' };
    recipients.roleHolders.mockResolvedValue([HSE]);
    recipients.member.mockImplementation(
      async (_c: string, id: string) =>
        [SUPERVISOR, HSE].find((m) => m.companyUserId === id) ?? null,
    );
    recipients.openingWorkspace.mockResolvedValue('project');
    context.readEntries.mockResolvedValue([
      entry({
        action: 'corrective_action.raised',
        entityType: 'hse_corrective_action',
        workspace: 'hse',
        actorUserId: 'M-CLIENT-HSE',
        metadata: { assignedToCompanyUserId: SUPERVISOR.companyUserId },
      }),
    ]);

    await dispatcher.runOnce(now);

    expect(recipients.openingWorkspace).toHaveBeenCalledWith(
      CONTRACT,
      SUPERVISOR.companyUserId,
      'hse',
    );
    expect(context.insert.mock.calls[0][0]).toEqual([
      expect.objectContaining({
        recipientUserId: HSE.userId,
        workspace: 'hse',
      }),
      expect.objectContaining({
        recipientUserId: SUPERVISOR.userId,
        workspace: 'project',
      }),
    ]);
  });

  it('tells the other side about an inspection, and the inviting company about an answer', async () => {
    const CLIENT_HSE = {
      userId: 'U-CH',
      companyId: CLIENT,
      companyUserId: 'M-CH',
    };
    const BUILDER_HSE = {
      userId: 'U-BH',
      companyId: BUILDER,
      companyUserId: 'M-BH',
    };
    recipients.roleHolders.mockResolvedValue([CLIENT_HSE, BUILDER_HSE]);
    recipients.companyAdmins.mockImplementation(async (_c: string, side) =>
      side === 'client' ? [PM] : [LEAD],
    );
    context.readEntries.mockResolvedValue([
      entry({
        action: 'inspection.completed',
        entityType: 'hse_inspection',
        workspace: 'hse',
        actorUserId: BUILDER_HSE.companyUserId,
      }),
      entry({
        action: 'contract.party_invitation_accepted',
        entityType: 'contract',
        workspace: null,
        entityId: CONTRACT,
      }),
    ]);

    await dispatcher.runOnce(now);

    // Both sides are read; the acting company's people are left out.
    expect(recipients.roleHolders).toHaveBeenCalledWith(
      CONTRACT,
      undefined,
      expect.any(Array),
    );
    const [inspection, invitation] = context.insert.mock.calls.map(([rows]) =>
      (rows as Array<{ recipientUserId: string }>).map(
        ({ recipientUserId }) => recipientUserId,
      ),
    );
    expect(inspection).toEqual([CLIENT_HSE.userId]);
    expect(invitation).toEqual([PM.userId]);
  });

  it('creates nothing for actions not in the catalogue, archived contracts or old entries', async () => {
    recipients.contractReference.mockImplementation(async (id: string) =>
      id === 'archived' ? null : 'CTR-014',
    );
    context.readEntries.mockResolvedValue([
      entry({ action: 'site_log.submitted' }),
      entry({ contractId: 'archived' }),
      entry({ entityId: '1b4e28ba-2fa1-11d2-883f-0016d3cca427' }),
    ]);

    const result = await dispatcher.runOnce(now);

    expect(recipients.roleHolders).not.toHaveBeenCalled();
    for (const [rows] of context.insert.mock.calls) expect(rows).toEqual([]);
    expect(result).toMatchObject({ processed: 3, created: 0, failed: 0 });
    expect(context.saveCursor).toHaveBeenCalledOnce();
  });

  it('skips an entry that fails and carries on with the rest', async () => {
    const broken = entry();
    const fine = entry();
    context.readEntries.mockResolvedValue([broken, fine]);
    context.insert
      .mockRejectedValueOnce(new Error('insert failed'))
      .mockImplementation(async (rows: unknown[]) => rows.length);

    const result = await dispatcher.runOnce(now);

    expect(result).toEqual({ processed: 2, created: 1, failed: 1, ran: true });
    expect(context.saveCursor).toHaveBeenCalledWith(fine.id);
    expect(Logger.prototype.error).toHaveBeenCalledWith(
      expect.stringContaining(broken.id),
    );
  });

  it('deletes expired notifications at most once an hour', async () => {
    const day = 24 * 60 * 60 * 1000;
    await dispatcher.runOnce(now);
    expect(context.deleteExpired).toHaveBeenCalledWith(
      new Date(now.getTime() - READ_RETENTION_DAYS * day),
      new Date(now.getTime() - UNREAD_RETENTION_DAYS * day),
    );

    await dispatcher.runOnce(new Date(now.getTime() + 10 * 60 * 1000));
    expect(context.deleteExpired).toHaveBeenCalledOnce();

    await dispatcher.runOnce(new Date(now.getTime() + 61 * 60 * 1000));
    expect(context.deleteExpired).toHaveBeenCalledTimes(2);
  });

  it('runs on an interval only when one is configured', () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    dispatcher.onModuleInit();
    expect(setIntervalSpy).not.toHaveBeenCalled();

    const scheduled = new NotificationDispatcher(
      { execute: vi.fn() },
      recipients as unknown as ContractNotificationRecipientService,
      { get: () => 10_000 } as unknown as ConfigService,
    );
    scheduled.onModuleInit();
    expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 10_000);
    scheduled.onModuleDestroy();
  });
});
