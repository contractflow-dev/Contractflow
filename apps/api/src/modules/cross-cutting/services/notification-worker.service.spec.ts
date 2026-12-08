import {
  EClientContractRole,
  EPartyType,
} from '@contractflow/contracts-schema';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { ContractRecipientsService } from '../../contract/services/contract-recipients.service';
import type { CompanyMemberDirectoryService } from '../../identity/services/company/company-member-directory.service';
import type {
  INewNotification,
  INotificationWorkerContext,
  INotificationWorkerUnitOfWork,
  IPendingActivity,
} from '../interfaces/notification-persistence.interface';
import { NotificationWorkerService } from './notification-worker.service';

const entry = (
  overrides: Partial<IPendingActivity> = {},
): IPendingActivity => ({
  id: 'act-1',
  contractId: 'contract-1',
  companyId: 'builder',
  actorCompanyUserId: 'lead',
  action: 'milestone.submitted',
  entityType: 'milestone',
  entityId: 'm-1',
  workspace: 'project',
  summary: 'Submitted milestone Foundations for review.',
  metadata: null,
  occurredAt: new Date('2026-12-08T10:00:00Z'),
  ...overrides,
});

describe('NotificationWorkerService', () => {
  let context: Record<keyof INotificationWorkerContext, Mock>;
  let contracts: Record<
    | 'findContract'
    | 'findPartyCompany'
    | 'findRoleHolders'
    | 'holdsWorkspaceRole'
    | 'findAssignedCompany',
    Mock
  >;
  let members: Record<'findActiveMemberIds' | 'findActiveAdminIds', Mock>;
  let worker: NotificationWorkerService;
  const inserted = (): INewNotification[] =>
    context.insert.mock.calls.flatMap(([rows]) => rows as INewNotification[]);

  beforeEach(() => {
    context = {
      tryLock: vi.fn().mockResolvedValue(true),
      findPending: vi.fn().mockResolvedValue([entry()]),
      findEarlierActor: vi.fn().mockResolvedValue(null),
      insert: vi.fn().mockResolvedValue(undefined),
      markProcessed: vi.fn().mockResolvedValue(undefined),
    };
    contracts = {
      findContract: vi.fn().mockResolvedValue({
        id: 'contract-1',
        referenceNumber: 'CF-001',
        title: 'Jetty',
        archived: false,
      }),
      findPartyCompany: vi.fn().mockResolvedValue('client'),
      findRoleHolders: vi.fn().mockResolvedValue([
        { companyUserId: 'pm', companyId: 'client' },
        { companyUserId: 'pm-left', companyId: 'client' },
      ]),
      holdsWorkspaceRole: vi.fn().mockResolvedValue(true),
      findAssignedCompany: vi.fn().mockResolvedValue('builder'),
    };
    members = {
      // Everyone but "pm-left" is still an active member.
      findActiveMemberIds: vi.fn(async (_company: string, ids: string[]) =>
        ids.filter((id) => id !== 'pm-left'),
      ),
      findActiveAdminIds: vi.fn().mockResolvedValue(['admin', 'lead']),
    };
    const unitOfWork: INotificationWorkerUnitOfWork = {
      execute: (operation) =>
        operation(context as unknown as INotificationWorkerContext),
    };
    worker = new NotificationWorkerService(
      unitOfWork,
      contracts as unknown as ContractRecipientsService,
      members as unknown as CompanyMemberDirectoryService,
    );
  });

  it('tells the active role holders and marks the entry handled', async () => {
    await expect(worker.runOnce()).resolves.toBe(1);

    expect(contracts.findRoleHolders).toHaveBeenCalledWith(
      'contract-1',
      EPartyType.AWARDING,
      [EClientContractRole.CLIENT_PROJECT_MANAGER],
    );
    expect(inserted()).toEqual([
      {
        companyId: 'client',
        recipientCompanyUserId: 'pm',
        contractId: 'contract-1',
        contractReference: 'CF-001',
        sourceActivityId: 'act-1',
        action: 'milestone.submitted',
        title: 'Milestone submitted for your review',
        body: 'CF-001 · Submitted milestone Foundations for review.',
        needsAction: true,
        subject: { type: 'milestone', id: 'm-1' },
      },
    ]);
    expect(context.markProcessed).toHaveBeenCalledWith(['act-1']);
  });

  it('never tells the member who acted', async () => {
    contracts.findRoleHolders.mockResolvedValue([
      { companyUserId: 'lead', companyId: 'builder' },
    ]);
    await worker.runOnce();
    expect(inserted()).toEqual([]);
    expect(context.markProcessed).toHaveBeenCalledWith(['act-1']);
  });

  it('tells the submitter of an outcome only while they still hold a role', async () => {
    context.findPending.mockResolvedValue([
      entry({
        id: 'act-2',
        action: 'milestone.approved',
        actorCompanyUserId: 'pm',
      }),
    ]);
    context.findEarlierActor.mockResolvedValue({
      companyUserId: 'lead',
      companyId: 'builder',
    });

    await worker.runOnce();
    expect(context.findEarlierActor).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'act-2' }),
      ['milestone.submitted', 'milestone.resubmitted'],
    );
    expect(inserted()).toEqual([
      expect.objectContaining({
        recipientCompanyUserId: 'lead',
        needsAction: false,
        title: 'Your milestone submission was approved',
      }),
    ]);

    context.insert.mockClear();
    contracts.holdsWorkspaceRole.mockResolvedValue(false);
    await worker.runOnce();
    expect(inserted()).toEqual([]);
  });

  it('asks the awarding company’s administrators for a second approval, without a role', async () => {
    context.findPending.mockResolvedValue([
      entry({
        action: 'variation.second_approval_requested',
        entityType: 'contract_variation',
        actorCompanyUserId: 'lead',
      }),
    ]);
    contracts.holdsWorkspaceRole.mockResolvedValue(false);

    await worker.runOnce();
    expect(members.findActiveAdminIds).toHaveBeenCalledWith('client');
    expect(inserted().map((row) => row.recipientCompanyUserId)).toEqual([
      'admin',
    ]);
  });

  it('tells the member a corrective action is assigned to', async () => {
    context.findPending.mockResolvedValue([
      entry({
        action: 'corrective_action.raised',
        entityType: 'hse_corrective_action',
        workspace: 'hse',
        actorCompanyUserId: 'hse-manager',
        metadata: { incidentId: 'inc-1', assignedToCompanyUserId: 'officer' },
      }),
    ]);
    await worker.runOnce();
    expect(contracts.findAssignedCompany).toHaveBeenCalledWith(
      'contract-1',
      'officer',
    );
    expect(inserted()).toEqual([
      expect.objectContaining({
        recipientCompanyUserId: 'officer',
        companyId: 'builder',
        subject: {
          type: 'corrective_action',
          id: 'm-1',
          incidentId: 'inc-1',
          inspectionId: null,
          workspace: 'hse',
        },
      }),
    ]);
  });

  it('links site staff to the Project workspace for an HSE record', async () => {
    context.findPending.mockResolvedValue([
      entry({
        action: 'corrective_action.raised',
        entityType: 'hse_corrective_action',
        workspace: 'hse',
        actorCompanyUserId: 'hse-manager',
        metadata: {
          incidentId: 'inc-1',
          assignedToCompanyUserId: 'supervisor',
        },
      }),
    ]);
    // The supervisor holds a Project role, not an HSE one.
    contracts.holdsWorkspaceRole.mockImplementation(
      async (_contract: string, _member: string, workspace: string) =>
        workspace === 'project',
    );
    await worker.runOnce();
    expect(inserted()).toEqual([
      expect.objectContaining({
        recipientCompanyUserId: 'supervisor',
        subject: expect.objectContaining({ workspace: 'project' }),
      }),
    ]);

    // Without any role that opens it, they aren't told.
    context.insert.mockClear();
    contracts.holdsWorkspaceRole.mockResolvedValue(false);
    await worker.runOnce();
    expect(inserted()).toEqual([]);
  });

  it('tells nobody about an archived contract', async () => {
    contracts.findContract.mockResolvedValue({
      id: 'contract-1',
      referenceNumber: 'CF-001',
      title: 'Jetty',
      archived: true,
    });
    await worker.runOnce();
    expect(inserted()).toEqual([]);
    expect(context.markProcessed).toHaveBeenCalledWith(['act-1']);
  });

  it('does nothing while another instance holds the lock', async () => {
    context.tryLock.mockResolvedValue(false);
    await expect(worker.runOnce()).resolves.toBeNull();
    expect(context.findPending).not.toHaveBeenCalled();
    expect(context.markProcessed).not.toHaveBeenCalled();
  });
});
