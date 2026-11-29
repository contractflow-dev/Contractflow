import { randomUUID } from 'node:crypto';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import {
  ECompanyRole,
  EClientContractRole,
  EContractStatus,
  EInvoiceStatus,
  EInvoiceType,
  EMilestoneStatus,
  EPartyType,
  EPaymentMethod,
  EPaymentStatus,
  EStatus,
  type ContractRole,
} from '@contractflow/contracts-schema';
import { CompanyContextGuard } from '../../../src/common/guards/company-context.guard';
import { ContractContextGuard } from '../../../src/common/guards/contract-context.guard';
import { SessionAuthGuard } from '../../../src/common/guards/session-auth.guard';
import { TypeOrmUnitOfWork } from '../../../src/common/database/typeorm-unit-of-work';
import { ContractParty } from '../../../src/modules/contract/entities/contract-party.entity';
import { ContractRoleAssignment } from '../../../src/modules/contract/entities/contract-role-assignment.entity';
import { ContractWorkspaceEntity } from '../../../src/modules/contract/entities/contract-workspace.entity';
import { Contract } from '../../../src/modules/contract/entities/contract.entity';
import { ContractPartyRepository } from '../../../src/modules/contract/repositories/contract-party.repository';
import { ContractRoleAssignmentRepository } from '../../../src/modules/contract/repositories/contract-role-assignment.repository';
import { ContractWorkspaceRepository } from '../../../src/modules/contract/repositories/contract-workspace.repository';
import { ContractRepository } from '../../../src/modules/contract/repositories/contract.repository';
import { ContractAccessService } from '../../../src/modules/contract/services/contract-access.service';
import { ContractStage } from '../../../src/modules/delivery/entities/contract-stage.entity';
import { Milestone } from '../../../src/modules/delivery/entities/milestone.entity';
import { InvoiceController } from '../../../src/modules/financial/controllers/invoice.controller';
import { PaymentController } from '../../../src/modules/financial/controllers/payment.controller';
import {
  INVOICE_READER,
  INVOICE_UNIT_OF_WORK,
} from '../../../src/modules/financial/interface/invoice-persistence.interface';
import {
  InvoiceContextFactory,
  TypeOrmInvoiceReader,
} from '../../../src/modules/financial/repositories/invoice-context.factory';
import { InvoiceService } from '../../../src/modules/financial/services/invoice.service';
import { PaymentService } from '../../../src/modules/financial/services/payment.service';
import { AppUser } from '../../../src/modules/identity/entities/app-user.entity';
import { CompanyUser } from '../../../src/modules/identity/entities/company-user.entity';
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
 * Payments over real HTTP and PostgreSQL, against invoices certified in the
 * same way as the invoice spec's: 5,000,000 gross is 4,375,000 net payable.
 * The client has a Finance Officer and two Finance Directors.
 */
describe('Payments (PostgreSQL)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let factory: ContractTestFactory;
  let sessions: SessionService;
  let cookieName: string;
  let contract: Contract;
  let milestone: Milestone;
  let clientFinance: CompanyUser;
  let contractorFinance: CompanyUser;
  let directorA: CompanyUser;
  let directorB: CompanyUser;

  beforeAll(async () => {
    dataSource = await initializePostgresTestDatabase(integrationEntities);
    factory = new ContractTestFactory(dataSource);
    sessions = new SessionService(
      new UserSessionRepository(dataSource.getRepository(UserSession)),
    );
    const access = new ContractAccessService(
      new CompanyUserRepository(dataSource.getRepository(CompanyUser)),
      new ContractPartyRepository(dataSource.getRepository(ContractParty)),
      new ContractRoleAssignmentRepository(
        dataSource.getRepository(ContractRoleAssignment),
      ),
      new ContractRepository(dataSource.getRepository(Contract)),
      new ContractWorkspaceRepository(
        dataSource.getRepository(ContractWorkspaceEntity),
        dataSource.getRepository(ContractParty),
      ),
    );
    const moduleRef = await Test.createTestingModule({
      controllers: [InvoiceController, PaymentController],
      providers: [
        { provide: ContractAccessService, useValue: access },
        {
          provide: INVOICE_UNIT_OF_WORK,
          useValue: new TypeOrmUnitOfWork(
            dataSource,
            new InvoiceContextFactory(),
          ),
        },
        {
          provide: INVOICE_READER,
          useValue: new TypeOrmInvoiceReader(dataSource.manager),
        },
        InvoiceService,
        PaymentService,
        {
          provide: CompanyScopeService,
          useValue: new CompanyScopeService(
            new CompanyUserRepository(dataSource.getRepository(CompanyUser)),
          ),
        },
        CompanyContextGuard,
        ContractContextGuard,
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
    const { company: client, member } = await factory.createCompanyMember(
      ECompanyRole.MEMBER,
    );
    clientFinance = member;
    contract = await factory.createAdditionalContract(client);
    await dataSource.getRepository(Contract).update(contract.id, {
      status: EContractStatus.ACTIVE,
      timezone: 'UTC',
      originalValueMinor: '100000000',
      currentValueMinor: '100000000',
      retentionRateBps: 500,
      advancePaymentRateBps: 1000,
      paymentTermsDays: 30,
    });
    const clientParty = await factory.createAdditionalParty(contract, client);
    clientParty.partyType = EPartyType.AWARDING;
    await dataSource.getRepository(ContractParty).save(clientParty);
    await factory.createAdditionalWorkspace(contract, clientFinance, 'finance');
    await factory.createAdditionalWorkspace(contract, clientFinance, 'project');
    await grant(
      clientParty,
      clientFinance,
      EClientContractRole.FINANCE_OFFICER,
    );

    const { company: contractor, member: finance } =
      await factory.createCompanyMember(ECompanyRole.MEMBER);
    contractorFinance = finance;
    const contractorParty = await factory.createAdditionalParty(
      contract,
      contractor,
    );
    await grant(
      contractorParty,
      contractorFinance,
      EClientContractRole.FINANCE_OFFICER,
    );
    directorA = await factory.createAdditionalMember(client);
    await grant(clientParty, directorA, EClientContractRole.FINANCE_DIRECTOR);
    directorB = await factory.createAdditionalMember(client);
    await grant(clientParty, directorB, EClientContractRole.FINANCE_DIRECTOR);

    const stages = dataSource.getRepository(ContractStage);
    const stage = await stages.save(
      stages.create({
        contractId: contract.id,
        name: 'Construction',
        sequence: 1,
        status: EStatus.IN_PROGRESS,
        weightBps: 10000,
        plannedStartDate: '2026-01-01',
        plannedEndDate: '2027-12-31',
      } as Partial<ContractStage>),
    );
    const milestones = dataSource.getRepository(Milestone);
    milestone = await milestones.save(
      milestones.create({
        contractId: contract.id,
        contractStageId: stage.id,
        title: 'Foundations',
        sequence: 1,
        status: EMilestoneStatus.PARTIALLY_APPROVED,
        progressBps: 8000,
        approvedBps: 8000,
        weightBps: 10000,
        isPaymentMilestone: true,
        amountMinor: '10000000',
        currencyCode: contract.currencyCode,
        dueDate: '2027-06-30',
      } as Partial<Milestone>),
    );
  });

  afterEach(async () => {
    await dataSource.query('DELETE FROM "payment" WHERE "contract_id" = $1', [
      contract.id,
    ]);
    await dataSource.query(
      'DELETE FROM "invoice" WHERE "contract_id" = $1 AND "resubmits_invoice_id" IS NOT NULL',
      [contract.id],
    );
    await dataSource.query('DELETE FROM "invoice" WHERE "contract_id" = $1', [
      contract.id,
    ]);
    await dataSource.query('DELETE FROM "milestone" WHERE "contract_id" = $1', [
      contract.id,
    ]);
    await dataSource.query(
      'DELETE FROM "contract_stage" WHERE "contract_id" = $1',
      [contract.id],
    );
    await factory.cleanup();
  });

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      await destroyPostgresTestDatabase();
    }
  }, 60_000);

  async function grant(
    party: ContractParty,
    member: CompanyUser,
    role: ContractRole,
  ) {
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

  async function as(member: CompanyUser) {
    const user = await dataSource
      .getRepository(AppUser)
      .findOneByOrFail({ id: member.userId });
    const { sessionToken } = await sessions.createSession(
      user,
      { ipAddress: null, userAgent: 'integration' },
      1,
    );
    const send = (
      method: 'get' | 'post' | 'patch' | 'delete',
      path: string,
      body?: object,
    ) => {
      const call = request(app.getHttpServer())
        [method](`/api/contract/${path}`)
        .set('Cookie', `${cookieName}=${sessionToken}`)
        .set('X-Company-Id', member.companyId)
        .set('X-Contract-Id', contract.id);
      return body ? call.send(body) : call;
    };
    return {
      get: (path: string) => send('get', path),
      post: (path: string, body: object = {}) => send('post', path, body),
      patch: (path: string, body: object) => send('patch', path, body),
      delete: (path: string) => send('delete', path),
    };
  }

  const draft = (amountMinor: string, extra: Record<string, unknown> = {}) => ({
    invoiceType: EInvoiceType.INTERIM,
    periodStart: '2027-01-01',
    periodEnd: '2027-01-31',
    vatRateBps: 750,
    withholdingTaxRateBps: 500,
    lines: [{ milestoneId: milestone.id, amountMinor }],
    ...extra,
  });

  const today = () => new Date().toISOString().slice(0, 10);

  /** A certified invoice of 5,000,000 gross: 4,375,000 net payable. */
  async function certifiedInvoice(): Promise<{ id: string }> {
    const contractor = await as(contractorFinance);
    const invoice = (await contractor.post('invoices', draft('5000000'))).body;
    await contractor.post(`invoices/${invoice.id}/submit`);
    await (await as(clientFinance)).post(`invoices/${invoice.id}/certify`, {});
    return invoice;
  }

  const payment = (
    invoiceId: string,
    amountMinor: string,
    extra: Record<string, unknown> = {},
  ) => ({
    invoiceId,
    amountMinor,
    paymentMethod: EPaymentMethod.BANK_TRANSFER,
    paymentDate: today(),
    externalReference: 'TRX-1',
    idempotencyKey: randomUUID(),
    ...extra,
  });

  it('records, approves and receives payments until the invoice is paid', async () => {
    const invoice = await certifiedInvoice();
    const officer = await as(clientFinance);
    const director = await as(directorA);
    const contractor = await as(contractorFinance);

    const first = await officer.post(
      'payments',
      payment(invoice.id, '1375000'),
    );
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({
      paymentReference: 'PAY-001',
      invoiceNumber: 'INV-001',
      status: EPaymentStatus.PENDING_APPROVAL,
      amountMinor: '1375000',
    });
    expect(first.body).not.toHaveProperty('idempotencyKey');
    // The contractor sees it only once approved.
    expect((await contractor.get(`payments/${first.body.id}`)).status).toBe(
      404,
    );

    const approved = await director.post(`payments/${first.body.id}/approve`);
    expect(approved.status).toBe(200);
    expect(approved.body.status).toBe(EPaymentStatus.APPROVED);
    let summary = (await contractor.get('invoices/summary')).body;
    expect(summary).toMatchObject({
      paidMinor: '0',
      paymentsAwaitingReceipt: 1,
    });

    const received = await contractor.post(
      `payments/${first.body.id}/confirm-receipt`,
    );
    expect(received.body.status).toBe(EPaymentStatus.RECEIVED);
    let paid = (await officer.get(`invoices/${invoice.id}`)).body;
    expect(paid).toMatchObject({
      status: EInvoiceStatus.PARTIALLY_PAID,
      amountPaidMinor: '1375000',
    });

    const rest = (
      await officer.post('payments', payment(invoice.id, '3000000'))
    ).body;
    await director.post(`payments/${rest.id}/approve`);
    await contractor.post(`payments/${rest.id}/confirm-receipt`);
    paid = (await officer.get(`invoices/${invoice.id}`)).body;
    expect(paid).toMatchObject({
      status: EInvoiceStatus.PAID,
      amountPaidMinor: '4375000',
    });
    summary = (await officer.get('invoices/summary')).body;
    expect(summary).toMatchObject({
      paidMinor: '4375000',
      paymentsAwaitingApproval: 0,
    });
    expect(
      (await officer.post('payments', payment(invoice.id, '1'))).status,
    ).toBe(409);
  });

  it('never lets payments add up to more than the net payable', async () => {
    const invoice = await certifiedInvoice();
    const officer = await as(clientFinance);
    expect(
      (await officer.post('payments', payment(invoice.id, '4375001'))).status,
    ).toBe(400);
    await officer.post('payments', payment(invoice.id, '4000000'));
    // The pending payment already holds 4,000,000 of it.
    expect(
      (await officer.post('payments', payment(invoice.id, '375001'))).status,
    ).toBe(400);
    const results = await Promise.all([
      officer.post('payments', payment(invoice.id, '375000')),
      officer.post('payments', payment(invoice.id, '375000')),
    ]);
    expect(results.map(({ status }) => status).sort()).toEqual([201, 400]);
  });

  it('needs a Finance Director other than the recorder', async () => {
    const invoice = await certifiedInvoice();
    const officer = await as(clientFinance);
    const recordedByDirector = (
      await (await as(directorA)).post('payments', payment(invoice.id, '1000'))
    ).body;
    expect(
      (
        await (
          await as(directorA)
        ).post(`payments/${recordedByDirector.id}/approve`)
      ).status,
    ).toBe(403);
    const officerPayment = (
      await officer.post('payments', payment(invoice.id, '1000'))
    ).body;
    expect(
      (await officer.post(`payments/${officerPayment.id}/approve`)).status,
    ).toBe(403);
    expect(
      (
        await (
          await as(directorB)
        ).post(`payments/${recordedByDirector.id}/approve`)
      ).status,
    ).toBe(200);
  });

  it('rejects with a reason, and lets the recorder cancel, freeing the amount', async () => {
    const invoice = await certifiedInvoice();
    const officer = await as(clientFinance);
    const director = await as(directorA);
    const a = (await officer.post('payments', payment(invoice.id, '4375000')))
      .body;
    expect(
      (await director.post(`payments/${a.id}/reject`, { reason: '' })).status,
    ).toBe(400);
    const rejected = await director.post(`payments/${a.id}/reject`, {
      reason: 'Wrong account.',
    });
    expect(rejected.body).toMatchObject({
      status: EPaymentStatus.REJECTED,
      rejectionReason: 'Wrong account.',
    });
    const b = (await officer.post('payments', payment(invoice.id, '4375000')))
      .body;
    expect((await director.post(`payments/${b.id}/cancel`)).status).toBe(403);
    const cancelled = await officer.post(`payments/${b.id}/cancel`);
    expect(cancelled.body.status).toBe(EPaymentStatus.CANCELLED);
    expect(
      (await officer.post('payments', payment(invoice.id, '4375000'))).status,
    ).toBe(201);
  });

  it('returns the same payment for a retried request', async () => {
    const invoice = await certifiedInvoice();
    const officer = await as(clientFinance);
    const body = payment(invoice.id, '1000');
    const first = await officer.post('payments', body);
    const again = await officer.post('payments', body);
    expect(again.status).toBe(201);
    expect(again.body.id).toBe(first.body.id);
    expect(
      (await officer.post('payments', { ...body, amountMinor: '2000' })).status,
    ).toBe(409);
  });

  it('keeps each step with its side, and dates within reason', async () => {
    const invoice = await certifiedInvoice();
    const contractor = await as(contractorFinance);
    const officer = await as(clientFinance);
    expect(
      (await contractor.post('payments', payment(invoice.id, '1000'))).status,
    ).toBe(403);
    expect(
      (
        await officer.post(
          'payments',
          payment(invoice.id, '1000', { paymentDate: '2999-01-01' }),
        )
      ).status,
    ).toBe(400);
    const pending = (
      await officer.post('payments', payment(invoice.id, '1000'))
    ).body;
    // The contractor can't confirm a payment the client hasn't approved.
    expect(
      (await contractor.post(`payments/${pending.id}/confirm-receipt`)).status,
    ).toBe(404);
    expect(
      (await officer.post(`payments/${pending.id}/confirm-receipt`)).status,
    ).toBe(403);
  });

  it('refuses to pay an invoice that is not certified', async () => {
    const contractor = await as(contractorFinance);
    const invoice = (await contractor.post('invoices', draft('1000'))).body;
    await contractor.post(`invoices/${invoice.id}/submit`);
    expect(
      (
        await (
          await as(clientFinance)
        ).post('payments', payment(invoice.id, '1'))
      ).status,
    ).toBe(409);
  });

  it('keeps a payment to its workflow in the database itself', async () => {
    const invoice = await certifiedInvoice();
    const officer = await as(clientFinance);
    const recorded = (
      await officer.post('payments', payment(invoice.id, '1000'))
    ).body;
    await expect(
      dataSource.query(
        `UPDATE "payment" SET "amount_minor" = 2 WHERE "id" = $1`,
        [recorded.id],
      ),
    ).rejects.toThrow(/next step/);
    await expect(
      dataSource.query(
        `UPDATE "payment" SET "status" = 'received', "receipt_confirmed_at" = now(), "receipt_confirmed_by_id" = "recorded_by_id" WHERE "id" = $1`,
        [recorded.id],
      ),
    ).rejects.toThrow(/next step/);
  });
});
