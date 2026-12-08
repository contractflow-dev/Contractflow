import { ulid } from 'ulid';
import type { DataSource } from 'typeorm';
import {
  ECompanyRole,
  EClientContractRole,
  EContractorContractRole,
  EPartyType,
  type ContractRole,
} from '@contractflow/contracts-schema';
import { TypeOrmUnitOfWork } from '../../../src/common/database/typeorm-unit-of-work';
import { ContractParty } from '../../../src/modules/contract/entities/contract-party.entity';
import { ContractRoleAssignment } from '../../../src/modules/contract/entities/contract-role-assignment.entity';
import type { Contract } from '../../../src/modules/contract/entities/contract.entity';
import { TypeOrmContractRecipientsReader } from '../../../src/modules/contract/repositories/contract-recipients.repository';
import { ContractRecipientsService } from '../../../src/modules/contract/services/contract-recipients.service';
import { ActivityLog } from '../../../src/modules/cross-cutting/entities/activity-log.entity';
import { Notification } from '../../../src/modules/cross-cutting/entities/notification.entity';
import {
  NotificationWorkerContextFactory,
  TypeOrmNotificationStore,
} from '../../../src/modules/cross-cutting/repositories/notification.repositories';
import { NotificationWorkerService } from '../../../src/modules/cross-cutting/services/notification-worker.service';
import { NotificationService } from '../../../src/modules/cross-cutting/services/notification.service';
import { CompanyUser } from '../../../src/modules/identity/entities/company-user.entity';
import { TypeOrmCompanyMemberDirectoryReader } from '../../../src/modules/identity/repositories/company-member-directory.repository';
import { CompanyUserRepository } from '../../../src/modules/identity/repositories/company-user.respository';
import { CompanyMemberDirectoryService } from '../../../src/modules/identity/services/company/company-member-directory.service';
import { CompanyScopeService } from '../../../src/modules/identity/services/company/company-scope.service';
import { ContractTestFactory } from '../../fixtures/contract-test.factory';
import { integrationEntities } from '../database/integration-entities';
import {
  destroyPostgresTestDatabase,
  initializePostgresTestDatabase,
} from '../database/postgres-test-database';

/**
 * The notification worker over real PostgreSQL: committed activity becomes
 * notifications for the right people, once, and each member reads only their
 * own.
 *
 * A contract between a client (Client Project Manager) and a contractor
 * (Contractor Project Lead).
 */
describe('Workflow notifications (PostgreSQL)', () => {
  let dataSource: DataSource;
  let factory: ContractTestFactory;
  let worker: NotificationWorkerService;
  let notifications: NotificationService;

  let contract: Contract;
  let manager: CompanyUser; // Client Project Manager
  let lead: CompanyUser; // Contractor Project Lead
  let clientAdmin: CompanyUser; // Company Administrator without a contract role

  beforeAll(async () => {
    dataSource = await initializePostgresTestDatabase(integrationEntities);
    factory = new ContractTestFactory(dataSource);
    const recipients = new ContractRecipientsService(
      new TypeOrmContractRecipientsReader(dataSource.manager),
    );
    worker = new NotificationWorkerService(
      new TypeOrmUnitOfWork(dataSource, new NotificationWorkerContextFactory()),
      recipients,
      new CompanyMemberDirectoryService(
        new TypeOrmCompanyMemberDirectoryReader(dataSource.manager),
      ),
    );
    notifications = new NotificationService(
      new TypeOrmNotificationStore(dataSource.manager),
      new CompanyScopeService(
        new CompanyUserRepository(dataSource.getRepository(CompanyUser)),
      ),
      recipients,
    );
  }, 60_000);

  beforeEach(async () => {
    const { company: client, member } = await factory.createCompanyMember(
      ECompanyRole.MEMBER,
    );
    manager = member;
    clientAdmin = await factory.createAdditionalMember(
      client,
      ECompanyRole.COMPANY_ADMIN,
    );
    contract = await factory.createAdditionalContract(client);
    const clientParty = await factory.createAdditionalParty(
      contract,
      client,
      EPartyType.AWARDING,
    );
    await factory.createAdditionalWorkspace(contract, manager, 'project');
    await grant(
      clientParty,
      manager,
      EClientContractRole.CLIENT_PROJECT_MANAGER,
    );

    const { company: contractor, member: contractorMember } =
      await factory.createCompanyMember(ECompanyRole.MEMBER);
    lead = contractorMember;
    const contractorParty = await factory.createAdditionalParty(
      contract,
      contractor,
      EPartyType.AWARDED,
    );
    await grant(
      contractorParty,
      lead,
      EContractorContractRole.CONTRACTOR_PROJECT_LEAD,
    );
  });

  afterEach(async () => {
    await factory.cleanup();
  });

  afterAll(async () => {
    await destroyPostgresTestDatabase();
  }, 60_000);

  // --- Helpers ---------------------------------------------------------------

  async function grant(
    party: ContractParty,
    member: CompanyUser,
    role: ContractRole,
  ): Promise<void> {
    const assignments = dataSource.getRepository(ContractRoleAssignment);
    await assignments.save(
      assignments.create({
        contractPartyId: party.id,
        companyUserId: member.id,
        companyId: member.companyId,
        role,
        isWorkspaceAdmin: false,
        assignedAt: new Date(),
        assignedById: member.id,
        revokedAt: null,
        revokedById: null,
      }),
    );
  }

  /** The contractor submits a milestone, as the delivery service records it. */
  function submission(entityId = ulid()) {
    return dataSource.getRepository(ActivityLog).create({
      contractId: contract.id,
      companyId: lead.companyId,
      actorUserId: lead.id,
      action: 'milestone.submitted',
      entityType: 'milestone',
      entityId,
      workspace: 'project',
      reason: null,
      summary: 'Submitted milestone Foundations for review.',
      changes: {},
      metadata: {},
      ipAddress: null,
      userAgent: null,
      requestId: null,
      occurredAt: new Date(),
    });
  }

  /** Runs the worker until nothing is left, as the scheduler does. */
  async function drain(): Promise<void> {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const handled = await worker.runOnce();
      if (handled === 0) return;
    }
    throw new Error('The notification worker never caught up.');
  }

  const onContract = () =>
    dataSource
      .getRepository(Notification)
      .find({ where: { contractId: contract.id } });

  // --- Tests -----------------------------------------------------------------

  it('asks the client’s project manager to review a submitted milestone', async () => {
    const entry = await dataSource
      .getRepository(ActivityLog)
      .save(submission());

    await drain();

    const rows = await onContract();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      companyId: manager.companyId,
      recipientCompanyUserId: manager.id,
      contractReference: contract.referenceNumber,
      sourceActivityId: entry.id,
      action: 'milestone.submitted',
      needsAction: true,
      subject: { type: 'milestone', id: entry.entityId },
      readAt: null,
    });
    const [{ processed }] = (await dataSource.query(
      `SELECT COUNT(*)::int AS processed FROM "notification_processed"
        WHERE "activity_id" = $1`,
      [entry.id],
    )) as Array<{ processed: number }>;
    expect(processed).toBe(1);
  });

  it('tells nobody about a change that was rolled back', async () => {
    const runner = dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      await runner.manager.getRepository(ActivityLog).save(submission());
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }

    await drain();
    expect(await onContract()).toEqual([]);
  });

  it('notifies once when two workers run together', async () => {
    await dataSource.getRepository(ActivityLog).save(submission());

    const results = await Promise.all([worker.runOnce(), worker.runOnce()]);
    await drain();

    // At most one of them held the lock at a time.
    expect(
      results.filter((handled) => handled === null).length,
    ).toBeLessThanOrEqual(1);
    expect(await onContract()).toHaveLength(1);
  });

  it('shows each member only their own notifications', async () => {
    await dataSource.getRepository(ActivityLog).save(submission());
    await drain();
    const asManager = { userId: manager.userId, companyId: manager.companyId };
    const asLead = { userId: lead.userId, companyId: lead.companyId };

    const page = await notifications.list(asManager, { page: 1, limit: 20 });
    const mine = page.data.filter((item) => item.contractId === contract.id);
    expect(mine).toHaveLength(1);
    await expect(notifications.unreadCount(asManager)).resolves.toMatchObject({
      unread: expect.any(Number),
    });

    const theirs = await notifications.list(asLead, { page: 1, limit: 20 });
    expect(
      theirs.data.filter((item) => item.contractId === contract.id),
    ).toEqual([]);
    // The lead can't mark the manager's notification read.
    await expect(notifications.markRead(asLead, mine[0].id)).rejects.toThrow(
      'Notification was not found.',
    );

    await notifications.markRead(asManager, mine[0].id);
    const [row] = await onContract();
    expect(row.readAt).toBeInstanceOf(Date);
  });

  it('asks the client’s administrators for a second approval, without a role', async () => {
    await dataSource.getRepository(ActivityLog).save(
      Object.assign(submission(), {
        action: 'variation.second_approval_requested',
        entityType: 'contract_variation',
        actorUserId: manager.id,
        companyId: manager.companyId,
      }),
    );
    await drain();

    const rows = await onContract();
    expect(rows.map((row) => row.recipientCompanyUserId)).toEqual([
      clientAdmin.id,
    ]);
    const page = await notifications.list(
      { userId: clientAdmin.userId, companyId: clientAdmin.companyId },
      { page: 1, limit: 20 },
    );
    expect(
      page.data.filter((item) => item.contractId === contract.id),
    ).toMatchObject([
      {
        needsAction: true,
        subject: { type: 'variation', id: rows[0].subject?.id },
      },
    ]);
  });

  it('hides a notification once the member no longer holds a role', async () => {
    await dataSource.getRepository(ActivityLog).save(submission());
    await drain();
    await dataSource
      .getRepository(ContractRoleAssignment)
      .update(
        { companyUserId: manager.id },
        { revokedAt: new Date(), revokedById: manager.id },
      );

    const page = await notifications.list(
      { userId: manager.userId, companyId: manager.companyId },
      { page: 1, limit: 20 },
    );
    expect(page.data.filter((item) => item.contractId === contract.id)).toEqual(
      [],
    );
  });
});
