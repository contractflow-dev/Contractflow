import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { ulid } from 'ulid';
import {
  EClientContractRole,
  EContractorContractRole,
  ECompanyRole,
  EPartyType,
  type ContractRole,
  type IPaginatedResponse,
  type NotificationItem,
} from '@contractflow/contracts-schema';
import { CompanyContextGuard } from '../../../src/common/guards/company-context.guard';
import { SessionAuthGuard } from '../../../src/common/guards/session-auth.guard';
import { TypeOrmUnitOfWork } from '../../../src/common/database/typeorm-unit-of-work';
import { ContractParty } from '../../../src/modules/contract/entities/contract-party.entity';
import { ContractRoleAssignment } from '../../../src/modules/contract/entities/contract-role-assignment.entity';
import { Contract } from '../../../src/modules/contract/entities/contract.entity';
import { ContractNotificationRecipientRepository } from '../../../src/modules/contract/repositories/contract-notification-recipient.repository';
import { ContractRepository } from '../../../src/modules/contract/repositories/contract.repository';
import { ContractNotificationRecipientService } from '../../../src/modules/contract/services/contract-notification-recipient.service';
import { ContractPortfolioService } from '../../../src/modules/contract/services/contract-portfolio.service';
import { NotificationController } from '../../../src/modules/cross-cutting/controllers/notification.controller';
import { ActivityLog } from '../../../src/modules/cross-cutting/entities/activity-log.entity';
import { NotificationDispatchState } from '../../../src/modules/cross-cutting/entities/notification-dispatch-state.entity';
import { Notification } from '../../../src/modules/cross-cutting/entities/notification.entity';
import type { INotificationDispatchContext } from '../../../src/modules/cross-cutting/interfaces/notification-persistence.interface';
import { NotificationDispatchContextFactory } from '../../../src/modules/cross-cutting/repositories/notification-dispatch-context.factory';
import { NotificationRepository } from '../../../src/modules/cross-cutting/repositories/notification.repository';
import { NotificationDispatcher } from '../../../src/modules/cross-cutting/services/notification-dispatcher.service';
import { NotificationService } from '../../../src/modules/cross-cutting/services/notification.service';
import { AppUser } from '../../../src/modules/identity/entities/app-user.entity';
import { CompanyUser } from '../../../src/modules/identity/entities/company-user.entity';
import type { Company } from '../../../src/modules/identity/entities/company.entity';
import { UserSession } from '../../../src/modules/identity/entities/user-session.entity';
import {
  APP_USER_REPOSITORY,
  AUTH_UNIT_OF_WORK,
} from '../../../src/modules/identity/interface/auth-persistence.interface';
import { CompanyUserRepository } from '../../../src/modules/identity/repositories/company-user.respository';
import { UserSessionRepository } from '../../../src/modules/identity/repositories/user-session.repository';
import { AuthService } from '../../../src/modules/identity/services/auth/auth.service';
import { PasswordService } from '../../../src/modules/identity/services/auth/password.service';
import { SessionService } from '../../../src/modules/identity/services/auth/session.service';
import { CompanyScopeService } from '../../../src/modules/identity/services/company/company-scope.service';
import { MailService } from '../../../src/modules/mail/mail.service';
import { ContractTestFactory } from '../../fixtures/contract-test.factory';
import { integrationEntities } from '../database/integration-entities';
import {
  destroyPostgresTestDatabase,
  initializePostgresTestDatabase,
} from '../database/postgres-test-database';

/**
 * From an activity entry to a person's inbox, on PostgreSQL: the real
 * dispatcher (its lock, cursor and inserts), the contract module's recipient
 * reads, and `/api/company/notifications` behind the real session and company
 * guards.
 */
describe('Notifications PostgreSQL integration', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let factory: ContractTestFactory;
  let sessions: SessionService;
  let cookieName: string;
  let dispatcher: NotificationDispatcher;

  let builder: Company; // the contractor (awarded)
  let client: Company; // the client (awarding)
  let contract: Contract;
  let clientParty: ContractParty;
  let builderParty: ContractParty;
  let lead: CompanyUser; // Contractor Project Lead
  let manager: CompanyUser; // Client Project Manager
  let clientAdmin: CompanyUser; // client Company Administrator, no role
  let clientFinance: CompanyUser; // client Finance Officer
  let managerRole: ContractRoleAssignment;

  /** Later than every entry written in a test, so they are all settled. */
  const later = () => new Date(Date.now() + 60_000);

  beforeAll(async () => {
    dataSource = await initializePostgresTestDatabase(integrationEntities);
    factory = new ContractTestFactory(dataSource);
    sessions = new SessionService(
      new UserSessionRepository(dataSource.getRepository(UserSession)),
    );
    const companyScope = new CompanyScopeService(
      new CompanyUserRepository(dataSource.getRepository(CompanyUser)),
    );
    const recipients = new ContractNotificationRecipientService(
      new ContractNotificationRecipientRepository(
        dataSource.getRepository(Contract),
        dataSource.getRepository(ContractParty),
      ),
    );
    dispatcher = new NotificationDispatcher(
      new TypeOrmUnitOfWork<INotificationDispatchContext>(
        dataSource,
        new NotificationDispatchContextFactory(),
      ),
      recipients,
      new ConfigService({ NOTIFICATION_DISPATCH_INTERVAL_MS: 0 }),
    );
    const notifications = new NotificationService(
      new NotificationRepository(dataSource.getRepository(Notification)),
      new ContractPortfolioService(
        companyScope,
        new ContractRepository(dataSource.getRepository(Contract)),
      ),
    );

    const moduleRef = await Test.createTestingModule({
      controllers: [NotificationController],
      providers: [
        { provide: NotificationService, useValue: notifications },
        { provide: CompanyScopeService, useValue: companyScope },
        CompanyContextGuard,
        { provide: APP_GUARD, useClass: SessionAuthGuard },
        AuthService,
        { provide: SessionService, useValue: sessions },
        { provide: AUTH_UNIT_OF_WORK, useValue: {} },
        { provide: ConfigService, useValue: new ConfigService({}) },
        { provide: MailService, useValue: {} },
        { provide: APP_USER_REPOSITORY, useValue: {} },
        { provide: PasswordService, useValue: {} },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api', { exclude: ['health'] });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
    cookieName = moduleRef.get(AuthService).sessionCookieName();
  }, 60_000);

  beforeEach(async () => {
    const lifecycle = await factory.createLifecycleFixture();
    builder = lifecycle.company; // its party is AWARDED
    contract = lifecycle.contract;
    lead = lifecycle.actor; // Contractor Project Lead
    builderParty = lifecycle.party;

    ({ company: client, member: clientAdmin } =
      await factory.createCompanyMember(ECompanyRole.COMPANY_ADMIN));
    clientParty = await factory.createAdditionalParty(
      contract,
      client,
      EPartyType.AWARDING,
    );
    manager = await factory.createAdditionalMember(client);
    managerRole = await grantRole(
      clientParty,
      manager,
      EClientContractRole.CLIENT_PROJECT_MANAGER,
    );
    clientFinance = await factory.createAdditionalMember(client);
    await grantRole(
      clientParty,
      clientFinance,
      EClientContractRole.FINANCE_OFFICER,
    );

    // Start the cursor just before this test's entries.
    await dataSource
      .getRepository(NotificationDispatchState)
      .update({ id: 1 }, { lastActivityLogId: ulid(Date.now() - 1_000) });
  });

  afterEach(async () => {
    // Contracts cascade to their activity and notifications.
    await factory.cleanup();
  });

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      await destroyPostgresTestDatabase();
    }
  }, 60_000);

  async function grantRole(
    party: ContractParty,
    member: CompanyUser,
    role: ContractRole,
  ): Promise<ContractRoleAssignment> {
    const assignments = dataSource.getRepository(ContractRoleAssignment);
    return assignments.save(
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

  async function writeActivity(
    actor: CompanyUser,
    action: string,
    extra: Partial<ActivityLog> = {},
  ): Promise<ActivityLog> {
    const logs = dataSource.getRepository(ActivityLog);
    return logs.save(
      logs.create({
        contractId: contract.id,
        companyId: actor.companyId,
        actorUserId: actor.id,
        action,
        entityType: 'milestone',
        entityId: ulid(),
        workspace: 'project',
        summary: 'Submitted milestone Foundations for approval.',
        reason: 'A reason nobody else should read',
        changes: {},
        metadata: {},
        occurredAt: new Date(),
        ...extra,
      }),
    );
  }

  async function signIn(member: CompanyUser): Promise<string> {
    const user = await dataSource
      .getRepository(AppUser)
      .findOneByOrFail({ id: member.userId });
    const { sessionToken } = await sessions.createSession(
      user,
      { ipAddress: null, userAgent: 'integration' },
      1,
    );
    return `${cookieName}=${sessionToken}`;
  }

  const inbox = async (
    member: CompanyUser,
    query: Record<string, string> = {},
  ) =>
    (
      await request(app.getHttpServer())
        .get('/api/company/notifications')
        .query(query)
        .set('Cookie', await signIn(member))
        .set('X-Company-Id', member.companyId)
        .expect(200)
    ).body as IPaginatedResponse<NotificationItem>;

  const unread = async (member: CompanyUser) =>
    (
      await request(app.getHttpServer())
        .get('/api/company/notifications/unread-count')
        .set('Cookie', await signIn(member))
        .set('X-Company-Id', member.companyId)
        .expect(200)
    ).body as { count: number };

  it("puts a milestone submission in the client Project Manager's inbox only", async () => {
    const entry = await writeActivity(lead, 'milestone.submitted');

    await expect(dispatcher.runOnce(later())).resolves.toMatchObject({
      ran: true,
      created: 1,
      failed: 0,
    });

    const page = await inbox(manager);
    expect(page.meta.totalItems).toBe(1);
    expect(page.data[0]).toEqual({
      id: expect.any(String),
      contractId: contract.id,
      action: 'milestone.submitted',
      workspace: 'project',
      entityType: 'milestone',
      entityId: entry.entityId,
      title: `${contract.referenceNumber}: A milestone is waiting for your approval`,
      body: 'Submitted milestone Foundations for approval.',
      createdAt: expect.any(String),
      readAt: null,
    });
    expect(JSON.stringify(page)).not.toContain('A reason nobody else');
    expect(await unread(manager)).toEqual({ count: 1 });

    // Not the person who acted, nor people without the role.
    for (const other of [lead, clientAdmin, clientFinance]) {
      expect((await inbox(other)).meta.totalItems).toBe(0);
    }
  });

  it('never notifies twice for the same entry', async () => {
    await writeActivity(lead, 'milestone.submitted');
    await dispatcher.runOnce(later());
    // Re-read from before the entry, as after a late commit.
    await dataSource
      .getRepository(NotificationDispatchState)
      .update({ id: 1 }, { lastActivityLogId: ulid(Date.now() - 60_000) });

    await expect(dispatcher.runOnce(later())).resolves.toMatchObject({
      created: 0,
    });
    expect((await inbox(manager)).meta.totalItems).toBe(1);
  });

  it('waits for an entry to settle before notifying', async () => {
    await writeActivity(lead, 'milestone.submitted');
    await expect(dispatcher.runOnce(new Date())).resolves.toMatchObject({
      processed: 0,
    });
    expect((await inbox(manager)).meta.totalItems).toBe(0);
  });

  it('asks the client Company Administrators for a second approval', async () => {
    await writeActivity(manager, 'variation.second_approval_requested', {
      entityType: 'variation',
    });
    await dispatcher.runOnce(later());
    expect((await inbox(clientAdmin)).data.map(({ title }) => title)).toEqual([
      `${contract.referenceNumber}: A variation needs your second approval`,
    ]);
    expect((await inbox(manager)).meta.totalItems).toBe(0);
  });

  it('tells contractor finance and the member who recorded it that a payment was approved', async () => {
    const director = await factory.createAdditionalMember(client);
    await grantRole(
      clientParty,
      director,
      EClientContractRole.FINANCE_DIRECTOR,
    );
    const builderFinance = await factory.createAdditionalMember(builder);
    await grantRole(
      builderParty,
      builderFinance,
      EContractorContractRole.FINANCE_OFFICER,
    );
    const payment = ulid();
    const finance = {
      entityType: 'payment',
      entityId: payment,
      workspace: 'finance' as const,
      summary: 'Recorded payment PAY-004.',
    };
    await writeActivity(clientFinance, 'payment.recorded', finance);
    await dispatcher.runOnce(later());
    expect((await inbox(director)).data.map(({ action }) => action)).toEqual([
      'payment.recorded',
    ]);

    await writeActivity(director, 'payment.approved', {
      ...finance,
      summary: 'Approved payment PAY-004.',
    });
    await dispatcher.runOnce(later());

    for (const member of [builderFinance, clientFinance]) {
      expect((await inbox(member, { unread: 'true' })).data).toEqual([
        expect.objectContaining({
          action: 'payment.approved',
          workspace: 'finance',
          entityId: payment,
          title: `${contract.referenceNumber}: A payment was approved`,
        }),
      ]);
    }
  });

  it('tells site staff assigned a corrective action, opening it in the Project workspace', async () => {
    const officer = await factory.createAdditionalMember(builder);
    await grantRole(builderParty, officer, EContractorContractRole.HSE_OFFICER);
    const supervisor = await factory.createAdditionalMember(builder);
    await grantRole(
      builderParty,
      supervisor,
      EContractorContractRole.CONTRACTOR_SITE_SUPERVISOR,
    );
    const colleague = await factory.createAdditionalMember(builder);
    await grantRole(
      builderParty,
      colleague,
      EContractorContractRole.HSE_MANAGER,
    );

    await writeActivity(officer, 'corrective_action.raised', {
      entityType: 'hse_corrective_action',
      workspace: 'hse',
      summary: 'Raised a corrective action on incident INC-002.',
      metadata: { incidentId: ulid(), assignedToCompanyUserId: supervisor.id },
    });
    await dispatcher.runOnce(later());

    expect((await inbox(supervisor)).data).toEqual([
      expect.objectContaining({
        action: 'corrective_action.raised',
        workspace: 'project',
      }),
    ]);
    // HSE roles open it in the HSE workspace; the officer who raised it hears nothing.
    expect((await inbox(colleague)).data).toEqual([
      expect.objectContaining({ workspace: 'hse' }),
    ]);
    expect((await inbox(officer)).data).toEqual([]);
  });

  it('marks one notification read, then all of them', async () => {
    await writeActivity(lead, 'milestone.submitted');
    await writeActivity(lead, 'milestone.resubmitted');
    await dispatcher.runOnce(later());
    const cookie = await signIn(manager);
    const [newest] = (await inbox(manager)).data;

    await request(app.getHttpServer())
      .post(`/api/company/notifications/${newest.id}/read`)
      .set('Cookie', cookie)
      .set('X-Company-Id', manager.companyId)
      .expect(204);
    expect(await unread(manager)).toEqual({ count: 1 });
    expect((await inbox(manager, { unread: 'true' })).meta.totalItems).toBe(1);

    await request(app.getHttpServer())
      .post('/api/company/notifications/read-all')
      .set('Cookie', cookie)
      .set('X-Company-Id', manager.companyId)
      .expect(204);
    expect(await unread(manager)).toEqual({ count: 0 });
    const all = await inbox(manager);
    expect(all.meta.totalItems).toBe(2);
    expect(all.data.every(({ readAt }) => readAt !== null)).toBe(true);
  });

  it("answers 404 for someone else's notification", async () => {
    await writeActivity(lead, 'milestone.submitted');
    await dispatcher.runOnce(later());
    const [mine] = (await inbox(manager)).data;

    await request(app.getHttpServer())
      .post(`/api/company/notifications/${mine.id}/read`)
      .set('Cookie', await signIn(clientFinance))
      .set('X-Company-Id', clientFinance.companyId)
      .expect(404);
    expect(await unread(manager)).toEqual({ count: 1 });
  });

  it('hides notifications once the reader can no longer see the contract, and shows them again with access', async () => {
    await writeActivity(lead, 'milestone.submitted');
    await dispatcher.runOnce(later());
    const [notification] = (await inbox(manager)).data;

    await dataSource
      .getRepository(ContractRoleAssignment)
      .update({ id: managerRole.id }, { revokedAt: new Date() });
    expect((await inbox(manager)).meta.totalItems).toBe(0);
    expect(await unread(manager)).toEqual({ count: 0 });
    await request(app.getHttpServer())
      .post(`/api/company/notifications/${notification.id}/read`)
      .set('Cookie', await signIn(manager))
      .set('X-Company-Id', manager.companyId)
      .expect(404);

    await dataSource
      .getRepository(ContractRoleAssignment)
      .update({ id: managerRole.id }, { revokedAt: null });
    expect(await unread(manager)).toEqual({ count: 1 });
  });

  it('notifies nobody about an archived contract', async () => {
    await writeActivity(lead, 'milestone.submitted');
    await dataSource
      .getRepository(Contract)
      .update({ id: contract.id }, { deletedAt: new Date() });
    await expect(dispatcher.runOnce(later())).resolves.toMatchObject({
      processed: 1,
      created: 0,
    });
  });

  it('refuses another company, and a request without one', async () => {
    const cookie = await signIn(manager);
    await request(app.getHttpServer())
      .get('/api/company/notifications')
      .set('Cookie', cookie)
      .set('X-Company-Id', builder.id)
      .expect((response) => {
        expect([403, 404]).toContain(response.status);
      });
    await request(app.getHttpServer())
      .get('/api/company/notifications')
      .set('Cookie', cookie)
      .expect(400);
    await request(app.getHttpServer())
      .get('/api/company/notifications')
      .set('X-Company-Id', manager.companyId)
      .expect(401);
  });

  it('lets only one dispatcher run at a time', async () => {
    await writeActivity(lead, 'milestone.submitted');
    const [first, second] = await Promise.all([
      dispatcher.runOnce(later()),
      dispatcher.runOnce(later()),
    ]);
    expect([first.created, second.created].sort()).toEqual([0, 1]);
    expect((await inbox(manager)).meta.totalItems).toBe(1);
  });
});
