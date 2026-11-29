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
  EContractorContractRole,
  EInvoiceStatus,
  EInvoiceType,
  EMilestoneStatus,
  EPartyType,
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
import {
  INVOICE_READER,
  INVOICE_UNIT_OF_WORK,
} from '../../../src/modules/financial/interface/invoice-persistence.interface';
import {
  InvoiceContextFactory,
  TypeOrmInvoiceReader,
} from '../../../src/modules/financial/repositories/invoice-context.factory';
import { InvoiceService } from '../../../src/modules/financial/services/invoice.service';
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
 * Invoices over real HTTP and PostgreSQL. The contract is worth 100,000,000
 * (minor units) with 5% retention and a 10% advance; its payment milestone
 * is worth 10,000,000 and 80% approved, so 8,000,000 can be invoiced.
 */
describe('Invoices (PostgreSQL)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let factory: ContractTestFactory;
  let sessions: SessionService;
  let cookieName: string;
  let contract: Contract;
  let milestone: Milestone;
  let clientFinance: CompanyUser;
  let contractorFinance: CompanyUser;
  let projectLead: CompanyUser;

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
      controllers: [InvoiceController],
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
    projectLead = await factory.createAdditionalMember(contractor);
    await grant(
      contractorParty,
      projectLead,
      EContractorContractRole.CONTRACTOR_PROJECT_LEAD,
    );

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

  it('drafts, submits and certifies an invoice with its deductions', async () => {
    const contractor = await as(contractorFinance);
    const billable = await contractor.get('invoices/billable-milestones');
    expect(billable.body).toEqual([
      expect.objectContaining({
        milestoneId: milestone.id,
        approvedAmountMinor: '8000000',
        billableMinor: '8000000',
        stageName: 'Construction',
      }),
    ]);
    const created = await contractor.post('invoices', draft('5000000'));
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      invoiceNumber: 'INV-001',
      status: EInvoiceStatus.DRAFT,
      grossAmountMinor: '5000000',
      // −250,000 retention, −500,000 advance, +375,000 VAT, −250,000 WHT.
      adjustmentsTotalMinor: '-625000',
      netPayableMinor: '4375000',
    });
    const client = await as(clientFinance);
    expect((await client.get(`invoices/${created.body.id}`)).status).toBe(404);

    const submitted = await contractor.post(
      `invoices/${created.body.id}/submit`,
    );
    expect(submitted.status).toBe(200);
    expect(submitted.body.issueDate).toBeTruthy();
    expect(submitted.body.dueDate > submitted.body.issueDate).toBe(true);

    const certified = await client.post(`invoices/${created.body.id}/certify`, {
      note: 'Checked against the milestone.',
    });
    expect(certified.status).toBe(200);
    expect(certified.body.status).toBe(EInvoiceStatus.CERTIFIED);
    expect(
      (await contractor.get('invoices/billable-milestones')).body[0]
        .billableMinor,
    ).toBe('3000000');

    const summary = await client.get('invoices/summary');
    expect(summary.body).toMatchObject({
      billedMinor: '5000000',
      certifiedMinor: '5000000',
      retentionHeldMinor: '250000',
      advanceRecoveredMinor: '500000',
      advanceTotalMinor: '10000000',
    });
  });

  it('refuses to bill more than the approved work left', async () => {
    const contractor = await as(contractorFinance);
    expect((await contractor.post('invoices', draft('8000001'))).status).toBe(
      400,
    );
    const first = (await contractor.post('invoices', draft('5000000'))).body;
    await contractor.post(`invoices/${first.id}/submit`);
    expect((await contractor.post('invoices', draft('3000001'))).status).toBe(
      400,
    );
  });

  it('lets only one of two competing invoices through', async () => {
    const contractor = await as(contractorFinance);
    const a = (await contractor.post('invoices', draft('5000000'))).body;
    const b = (await contractor.post('invoices', draft('5000000'))).body;
    const results = await Promise.all([
      contractor.post(`invoices/${a.id}/submit`),
      contractor.post(`invoices/${b.id}/submit`),
    ]);
    expect(results.map(({ status }) => status).sort()).toEqual([200, 400]);
  });

  it('rejects with a reason, and a new invoice resubmits it once', async () => {
    const contractor = await as(contractorFinance);
    const client = await as(clientFinance);
    const original = (await contractor.post('invoices', draft('5000000'))).body;
    await contractor.post(`invoices/${original.id}/submit`);
    expect(
      (await client.post(`invoices/${original.id}/reject`, { reason: '' }))
        .status,
    ).toBe(400);
    const rejected = await client.post(`invoices/${original.id}/reject`, {
      reason: 'Wrong period.',
    });
    expect(rejected.body.status).toBe(EInvoiceStatus.REJECTED);
    // The rejected amount is billable again.
    expect(
      (await contractor.get('invoices/billable-milestones')).body[0]
        .billableMinor,
    ).toBe('8000000');

    const again = await contractor.post(
      'invoices',
      draft('5000000', {
        resubmitsInvoiceId: original.id,
        periodStart: '2027-02-01',
        periodEnd: '2027-02-28',
      }),
    );
    expect(again.status).toBe(201);
    expect(again.body.resubmits).toMatchObject({
      id: original.id,
      rejectionReason: 'Wrong period.',
    });
    expect(
      (
        await contractor.post(
          'invoices',
          draft('1000', { resubmitsInvoiceId: original.id }),
        )
      ).status,
    ).toBe(409);
  });

  it('keeps each step with its side', async () => {
    const contractor = await as(contractorFinance);
    const client = await as(clientFinance);
    expect((await client.post('invoices', draft('1000'))).status).toBe(403);
    const invoice = (await contractor.post('invoices', draft('1000'))).body;
    await contractor.post(`invoices/${invoice.id}/submit`);
    expect(
      (await contractor.post(`invoices/${invoice.id}/certify`, {})).status,
    ).toBe(403);
    // A Project role alone opens no Finance workspace.
    expect((await (await as(projectLead)).get('invoices')).status).toBe(403);
  });

  it('keeps a submitted invoice and its lines fixed in the database itself', async () => {
    const contractor = await as(contractorFinance);
    const invoice = (await contractor.post('invoices', draft('1000'))).body;
    await contractor.post(`invoices/${invoice.id}/submit`);
    await expect(
      dataSource.query(
        `UPDATE "invoice" SET "gross_amount_minor" = 1 WHERE "id" = $1`,
        [invoice.id],
      ),
    ).rejects.toThrow(/can't change/);
    await expect(
      dataSource.query(
        `UPDATE "invoice_line_item" SET "amount_minor" = 1 WHERE "invoice_id" = $1`,
        [invoice.id],
      ),
    ).rejects.toThrow(/can't change/);
    expect(
      (await contractor.patch(`invoices/${invoice.id}`, { vatRateBps: 0 }))
        .status,
    ).toBe(409);
  });

  it('discards a draft', async () => {
    const contractor = await as(contractorFinance);
    const invoice = (await contractor.post('invoices', draft('1000'))).body;
    expect((await contractor.delete(`invoices/${invoice.id}`)).status).toBe(
      204,
    );
    expect((await contractor.get(`invoices/${invoice.id}`)).status).toBe(404);
    void randomUUID;
  });
});
