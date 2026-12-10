import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { ulid } from 'ulid';
import {
  ECompanyRole,
  ECurrencyCode,
  EContractorContractRole,
  EPartyType,
  type ContractRole,
} from '@contractflow/contracts-schema';
import { CompanyContextGuard } from '../../../src/common/guards/company-context.guard';
import { ContractContextGuard } from '../../../src/common/guards/contract-context.guard';
import { SessionAuthGuard } from '../../../src/common/guards/session-auth.guard';
import { TypeOrmUnitOfWork } from '../../../src/common/database/typeorm-unit-of-work';
import {
  ContractGroupController,
  ContractGroupMembershipController,
} from '../../../src/modules/contract-group/controllers/contract-group.controller';
import {
  CONTRACT_GROUP_READER,
  CONTRACT_GROUP_UNIT_OF_WORK,
} from '../../../src/modules/contract-group/interfaces/contract-group-persistence.interface';
import {
  ContractGroupContextFactory,
  TypeOrmContractGroupReader,
} from '../../../src/modules/contract-group/repositories/contract-group-context.factory';
import { ContractGroupService } from '../../../src/modules/contract-group/services/contract-group.service';
import { CompanyAuditLogWriterFactory } from '../../../src/modules/identity/repositories/company-audit-log-writer.factory';
import { ContractParty } from '../../../src/modules/contract/entities/contract-party.entity';
import { ContractRoleAssignment } from '../../../src/modules/contract/entities/contract-role-assignment.entity';
import { ContractWorkspaceEntity } from '../../../src/modules/contract/entities/contract-workspace.entity';
import { Contract } from '../../../src/modules/contract/entities/contract.entity';
import { CONTRACT_PORTFOLIO_READER } from '../../../src/modules/contract/interfaces/contract-portfolio-persistence.interface';
import { ContractPartyRepository } from '../../../src/modules/contract/repositories/contract-party.repository';
import { ContractRoleAssignmentRepository } from '../../../src/modules/contract/repositories/contract-role-assignment.repository';
import { ContractWorkspaceRepository } from '../../../src/modules/contract/repositories/contract-workspace.repository';
import { ContractRepository } from '../../../src/modules/contract/repositories/contract.repository';
import { ContractAccessService } from '../../../src/modules/contract/services/contract-access.service';
import { ContractPortfolioService } from '../../../src/modules/contract/services/contract-portfolio.service';
import { FINANCIAL_TOTALS_READER } from '../../../src/modules/financial/interface/financial-totals-persistence.interface';
import { TypeOrmFinancialTotalsReader } from '../../../src/modules/financial/repositories/financial-totals.repository';
import { FinancialTotalsService } from '../../../src/modules/financial/services/financial-totals.service';
import { AppUser } from '../../../src/modules/identity/entities/app-user.entity';
import type { Company } from '../../../src/modules/identity/entities/company.entity';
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
import { installPostgresFailureTrigger } from '../database/postgres-failure-trigger';
import {
  destroyPostgresTestDatabase,
  initializePostgresTestDatabase,
} from '../database/postgres-test-database';

/**
 * Contract groups over real HTTP and PostgreSQL.
 *
 * The builder company is awarded `awardedNgn` by a client (NGN) and awards
 * `awardingUsd` to a subcontractor (USD); `archived` is archived. Its
 * administrator sees every contract; its member holds a role on
 * `awardedNgn` only.
 */
describe('Contract groups (PostgreSQL)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let factory: ContractTestFactory;
  let sessions: SessionService;
  let cookieName: string;

  let builder: Company;
  let builderAdmin: CompanyUser;
  let builderMember: CompanyUser;
  let client: Company;
  let clientAdmin: CompanyUser;
  let outsiderAdmin: CompanyUser;
  let awardedNgn: Contract;
  let awardingUsd: Contract;
  let archived: Contract;

  beforeAll(async () => {
    dataSource = await initializePostgresTestDatabase(integrationEntities);
    factory = new ContractTestFactory(dataSource);
    sessions = new SessionService(
      new UserSessionRepository(dataSource.getRepository(UserSession)),
    );
    const companyUsers = new CompanyUserRepository(
      dataSource.getRepository(CompanyUser),
    );
    const contracts = new ContractRepository(
      dataSource.getRepository(Contract),
    );
    const access = new ContractAccessService(
      companyUsers,
      new ContractPartyRepository(dataSource.getRepository(ContractParty)),
      new ContractRoleAssignmentRepository(
        dataSource.getRepository(ContractRoleAssignment),
      ),
      contracts,
      new ContractWorkspaceRepository(
        dataSource.getRepository(ContractWorkspaceEntity),
        dataSource.getRepository(ContractParty),
      ),
    );
    const moduleRef = await Test.createTestingModule({
      controllers: [ContractGroupController, ContractGroupMembershipController],
      providers: [
        ContractGroupService,
        {
          provide: CONTRACT_GROUP_UNIT_OF_WORK,
          useValue: new TypeOrmUnitOfWork(
            dataSource,
            new ContractGroupContextFactory(new CompanyAuditLogWriterFactory()),
          ),
        },
        {
          provide: CONTRACT_GROUP_READER,
          useValue: new TypeOrmContractGroupReader(dataSource.manager),
        },
        { provide: ContractAccessService, useValue: access },
        { provide: CONTRACT_PORTFOLIO_READER, useValue: contracts },
        ContractPortfolioService,
        {
          provide: FINANCIAL_TOTALS_READER,
          useValue: new TypeOrmFinancialTotalsReader(dataSource.manager),
        },
        FinancialTotalsService,
        {
          provide: CompanyScopeService,
          useValue: new CompanyScopeService(companyUsers),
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
    ({ company: builder, member: builderAdmin } =
      await factory.createCompanyMember(ECompanyRole.COMPANY_ADMIN));
    builderMember = await factory.createAdditionalMember(builder);
    ({ company: client, member: clientAdmin } =
      await factory.createCompanyMember(ECompanyRole.COMPANY_ADMIN));
    const { company: subcontractor, member: subAdmin } =
      await factory.createCompanyMember(ECompanyRole.COMPANY_ADMIN);
    ({ member: outsiderAdmin } = await factory.createCompanyMember(
      ECompanyRole.COMPANY_ADMIN,
    ));

    awardedNgn = await factory.createAdditionalContract(client);
    const clientParty = await factory.createAdditionalParty(
      awardedNgn,
      client,
      EPartyType.AWARDING,
    );
    const builderAwarded = await factory.createAdditionalParty(
      awardedNgn,
      builder,
      EPartyType.AWARDED,
    );
    await grant(
      builderAwarded,
      builderMember,
      EContractorContractRole.CONTRACTOR_PROJECT_LEAD,
    );

    awardingUsd = await factory.createAdditionalContract(builder);
    await dataSource.getRepository(Contract).update(awardingUsd.id, {
      currencyCode: ECurrencyCode.USD,
      originalValueMinor: '50000',
      currentValueMinor: '50000',
    });
    const builderAwarding = await factory.createAdditionalParty(
      awardingUsd,
      builder,
      EPartyType.AWARDING,
    );
    const subParty = await factory.createAdditionalParty(
      awardingUsd,
      subcontractor,
      EPartyType.AWARDED,
    );

    archived = await factory.createAdditionalContract(builder);
    await factory.createAdditionalParty(archived, builder, EPartyType.AWARDING);
    await dataSource
      .getRepository(Contract)
      .update(archived.id, { deletedAt: new Date() });

    // Amounts the builder receives on awardedNgn: one certified invoice of
    // 60,000 with 20,000 received and 10,000 approved, plus a draft that
    // must not count.
    const certified = await invoice({
      contract: awardedNgn,
      issuer: builderAwarded,
      payer: clientParty,
      creator: builderAdmin,
      certifier: clientAdmin,
      status: 'partially_paid',
      net: 60000,
      paid: 20000,
      currency: 'NGN',
      sequence: 1,
    });
    await payment(awardedNgn, certified, 10000, 'NGN', clientAdmin, 1);
    await invoice({
      contract: awardedNgn,
      issuer: builderAwarded,
      payer: clientParty,
      creator: builderAdmin,
      status: 'draft',
      net: 99999,
      paid: 0,
      currency: 'NGN',
      sequence: 2,
    });
    // Amounts the builder pays out on awardingUsd: 30,000 invoiced and paid.
    await invoice({
      contract: awardingUsd,
      issuer: subParty,
      payer: builderAwarding,
      creator: subAdmin,
      certifier: builderAdmin,
      status: 'paid',
      net: 30000,
      paid: 30000,
      currency: 'USD',
      sequence: 1,
    });
  });

  afterEach(async () => {
    for (const contract of [awardedNgn, awardingUsd, archived]) {
      await dataSource.query('DELETE FROM "payment" WHERE "contract_id" = $1', [
        contract.id,
      ]);
      await dataSource.query('DELETE FROM "invoice" WHERE "contract_id" = $1', [
        contract.id,
      ]);
    }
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

  async function invoice(spec: {
    contract: Contract;
    issuer: ContractParty;
    payer: ContractParty;
    creator: CompanyUser;
    certifier?: CompanyUser;
    status: 'draft' | 'partially_paid' | 'paid';
    net: number;
    paid: number;
    currency: string;
    sequence: number;
  }): Promise<string> {
    const id = ulid();
    const submitted = spec.status !== 'draft';
    await dataSource.query(
      `INSERT INTO "invoice"
         ("id", "contract_id", "issued_by_party_id", "billed_to_party_id",
          "invoice_number", "invoice_type", "status", "issue_date", "due_date",
          "period_start", "period_end", "currency_code", "gross_amount_minor",
          "adjustments_total_minor", "net_payable_minor", "amount_paid_minor",
          "submitted_at", "submitted_by_id", "certified_at", "certified_by_id",
          "sequence", "created_by_id")
       VALUES ($1, $2, $3, $4, $5, 'interim', $6, $7, $7, '2027-01-01',
               '2027-01-31', $8, $9, 0, $9, $10, $11, $12, $13, $14, $15, $16)`,
      [
        id,
        spec.contract.id,
        spec.issuer.id,
        spec.payer.id,
        `INV-${spec.sequence}`,
        spec.status,
        submitted ? '2027-02-01' : null,
        spec.currency,
        spec.net,
        spec.paid,
        submitted ? new Date() : null,
        submitted ? spec.creator.id : null,
        spec.certifier ? new Date() : null,
        spec.certifier?.id ?? null,
        spec.sequence,
        spec.creator.id,
      ],
    );
    return id;
  }

  async function payment(
    contract: Contract,
    invoiceId: string,
    amount: number,
    currency: string,
    recorder: CompanyUser,
    sequence: number,
  ) {
    const approver = await factory.createAdditionalMember(client);
    await dataSource.query(
      `INSERT INTO "payment"
         ("id", "contract_id", "invoice_id", "payment_reference",
          "idempotency_key", "amount_minor", "currency_code",
          "invoice_amount_minor", "invoice_currency_code", "payment_method",
          "status", "payment_date", "recorded_at", "recorded_by_id",
          "approved_at", "approved_by_id", "sequence")
       VALUES ($1, $2, $3, $4, $1, $5, $6, $5, $6, 'bank_transfer',
               'approved', '2027-02-10', now(), $7, now(), $8, $9)`,
      [
        ulid(),
        contract.id,
        invoiceId,
        `PAY-${sequence}`,
        amount,
        currency,
        recorder.id,
        approver.id,
        sequence,
      ],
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
    const call = (
      method: 'get' | 'post' | 'patch' | 'put' | 'delete',
      path: string,
      contractId?: string,
    ) => {
      const req = request(app.getHttpServer())
        [method](`/api/${path}`)
        .set('Cookie', `${cookieName}=${sessionToken}`)
        .set('X-Company-Id', member.companyId);
      return contractId ? req.set('X-Contract-Id', contractId) : req;
    };
    return {
      get: (path: string) => call('get', path),
      post: (path: string, body: object) => call('post', path).send(body),
      patch: (path: string, body: object) => call('patch', path).send(body),
      delete: (path: string) => call('delete', path),
      groupOf: (contractId: string) =>
        call('get', 'contract/group', contractId),
      assign: (contractId: string, groupId: string) =>
        call('put', 'contract/group', contractId).send({ groupId }),
      unassign: (contractId: string) =>
        call('delete', 'contract/group', contractId),
    };
  }

  async function builderGroup(name = 'Lagos programme') {
    const admin = await as(builderAdmin);
    const created = await admin.post('contract-groups', { name });
    expect(created.status).toBe(201);
    return created.body as { id: string; name: string };
  }

  it('lets only a Company Administrator create a group, with unique names', async () => {
    const member = await as(builderMember);
    expect(
      (await member.post('contract-groups', { name: 'Mine' })).status,
    ).toBe(403);

    await builderGroup('Lagos programme');
    const admin = await as(builderAdmin);
    const duplicate = await admin.post('contract-groups', {
      name: '  lagos PROGRAMME ',
    });
    expect(duplicate.status).toBe(409);
    expect((await admin.post('contract-groups', { name: '' })).status).toBe(
      400,
    );
  });

  it('shows the administrator every contract and keeps paid out and received apart', async () => {
    const group = await builderGroup();
    const admin = await as(builderAdmin);
    expect((await admin.assign(awardedNgn.id, group.id)).status).toBe(200);
    expect((await admin.assign(awardingUsd.id, group.id)).status).toBe(200);

    const overview = await admin.get(`contract-groups/${group.id}/overview`);
    expect(overview.status).toBe(200);
    expect(overview.body.group.contractCount).toBe(2);
    expect(overview.body.totals).toEqual([
      {
        currencyCode: 'NGN',
        awarded: {
          contractCount: 1,
          contractValueMinor: '100000',
          invoicedMinor: '60000',
          approvedMinor: '10000',
          paidMinor: '20000',
          outstandingMinor: '40000',
        },
        awarding: {
          contractCount: 0,
          contractValueMinor: '0',
          invoicedMinor: '0',
          approvedMinor: '0',
          paidMinor: '0',
          outstandingMinor: '0',
        },
      },
      {
        currencyCode: 'USD',
        awarded: {
          contractCount: 0,
          contractValueMinor: '0',
          invoicedMinor: '0',
          approvedMinor: '0',
          paidMinor: '0',
          outstandingMinor: '0',
        },
        awarding: {
          contractCount: 1,
          contractValueMinor: '50000',
          invoicedMinor: '30000',
          approvedMinor: '0',
          paidMinor: '30000',
          outstandingMinor: '0',
        },
      },
    ]);

    const rows = await admin.get(`contract-groups/${group.id}/contracts`);
    expect(rows.body.meta.totalItems).toBe(2);
    expect(
      Object.fromEntries(
        rows.body.data.map((row: { id: string; paidMinor: string }) => [
          row.id,
          row.paidMinor,
        ]),
      ),
    ).toEqual({ [awardedNgn.id]: '20000', [awardingUsd.id]: '30000' });
  });

  it('lists groups to a member, but opens their figures to administrators only', async () => {
    const group = await builderGroup();
    const admin = await as(builderAdmin);
    await admin.assign(awardedNgn.id, group.id);
    await admin.assign(awardingUsd.id, group.id);

    const member = await as(builderMember);
    const list = await member.get('contract-groups');
    expect(list.status).toBe(200);
    // Counted over the contracts the member holds a role on.
    expect(list.body.data).toEqual([
      expect.objectContaining({ id: group.id, contractCount: 1 }),
    ]);
    expect(
      (await member.get(`contract-groups/${group.id}/overview`)).status,
    ).toBe(403);
    expect(
      (await member.get(`contract-groups/${group.id}/contracts`)).status,
    ).toBe(403);
    // Seeing a group never lets a member change it.
    expect((await member.assign(awardedNgn.id, group.id)).status).toBe(403);
    // A contract they hold no role on stays hidden.
    expect((await member.groupOf(awardingUsd.id)).status).toBe(404);
  });

  it('keeps groups private to their company', async () => {
    const group = await builderGroup();
    const outsider = await as(outsiderAdmin);
    expect(
      (await outsider.get(`contract-groups/${group.id}/overview`)).status,
    ).toBe(404);
    expect(
      (await outsider.patch(`contract-groups/${group.id}`, { name: 'X' }))
        .status,
    ).toBe(404);
    expect((await outsider.delete(`contract-groups/${group.id}`)).status).toBe(
      404,
    );

    // The client may group the same contract its own way.
    const clientSide = await as(clientAdmin);
    const clientGroup = (
      await clientSide.post('contract-groups', { name: 'Lagos programme' })
    ).body;
    await (await as(builderAdmin)).assign(awardedNgn.id, group.id);
    expect((await clientSide.assign(awardedNgn.id, group.id)).status).toBe(404);
    expect(
      (await clientSide.assign(awardedNgn.id, clientGroup.id)).status,
    ).toBe(200);
    expect(
      (await (await as(builderAdmin)).groupOf(awardedNgn.id)).body,
    ).toEqual({ group: { id: group.id, name: 'Lagos programme' } });
  });

  it('refuses contracts the company cannot see or has archived', async () => {
    const group = await builderGroup();
    const admin = await as(builderAdmin);
    expect((await admin.assign(archived.id, group.id)).status).toBe(404);
    const foreign = await factory.createAdditionalContract(client);
    await factory.createAdditionalParty(foreign, client, EPartyType.AWARDING);
    expect((await admin.assign(foreign.id, group.id)).status).toBe(404);
  });

  it('moves a contract between groups and ungroups it when its group is deleted', async () => {
    const first = await builderGroup('First');
    const second = await builderGroup('Second');
    const admin = await as(builderAdmin);
    await admin.assign(awardedNgn.id, first.id);
    await admin.assign(awardedNgn.id, second.id);

    const groups = (await admin.get('contract-groups')).body.data as Array<{
      name: string;
      contractCount: number;
    }>;
    expect(
      groups.map(({ name, contractCount }) => [name, contractCount]),
    ).toEqual([
      ['First', 0],
      ['Second', 1],
    ]);

    expect((await admin.delete(`contract-groups/${second.id}`)).status).toBe(
      204,
    );
    expect((await admin.groupOf(awardedNgn.id)).body).toEqual({ group: null });
    const stillThere = await dataSource
      .getRepository(Contract)
      .findOneBy({ id: awardedNgn.id });
    expect(stillThere).not.toBeNull();

    await admin.assign(awardedNgn.id, first.id);
    expect((await admin.unassign(awardedNgn.id)).status).toBe(204);
    expect((await admin.groupOf(awardedNgn.id)).body).toEqual({ group: null });
  });

  /** The company's audit entries, oldest first. */
  const auditTrail = async (companyId: string) =>
    (await dataSource.query(
      `SELECT "action", "summary", "actor_company_user_id" AS actor
         FROM "company_audit_log"
        WHERE "company_id" = $1 AND "action" LIKE 'contract_group.%'
        ORDER BY "occurred_at", "id"`,
      [companyId],
    )) as Array<{ action: string; summary: string; actor: string }>;

  it('records every group change in the company audit trail', async () => {
    const group = await builderGroup('Lagos');
    const admin = await as(builderAdmin);
    await admin.patch(`contract-groups/${group.id}`, { name: 'Lagos site' });
    await admin.assign(awardedNgn.id, group.id);
    await admin.unassign(awardedNgn.id);
    await admin.delete(`contract-groups/${group.id}`);

    const trail = await auditTrail(builder.id);
    expect(trail.map(({ action }) => action)).toEqual([
      'contract_group.created',
      'contract_group.updated',
      'contract_group.contract_added',
      'contract_group.contract_removed',
      'contract_group.deleted',
    ]);
    expect(trail.every(({ actor }) => actor === builderAdmin.id)).toBe(true);
    // Only the acting company's trail.
    expect(await auditTrail(client.id)).toEqual([]);
  });

  it('keeps a change only together with its audit entry', async () => {
    const group = await builderGroup('Lagos');
    const removeFailure = await installPostgresFailureTrigger(dataSource, {
      table: 'company_audit_log',
      companyId: builder.id,
      marker: 'contract_group.contract_added',
      column: 'action',
    });
    try {
      const admin = await as(builderAdmin);
      expect((await admin.assign(awardedNgn.id, group.id)).status).not.toBe(
        200,
      );
    } finally {
      await removeFailure();
    }
    // The audit entry failed, so the contract was not grouped either.
    expect(
      (await (await as(builderAdmin)).groupOf(awardedNgn.id)).body,
    ).toEqual({
      group: null,
    });
  });

  it('refuses to change or delete an audit entry', async () => {
    await builderGroup('Lagos');
    await expect(
      dataSource.query(
        `UPDATE "company_audit_log" SET "summary" = 'edited' WHERE "company_id" = $1`,
        [builder.id],
      ),
    ).rejects.toThrow(/audit trail can't be changed/);
    await expect(
      dataSource.query(
        `DELETE FROM "company_audit_log" WHERE "company_id" = $1`,
        [builder.id],
      ),
    ).rejects.toThrow(/audit trail can't be changed/);
  });
});
