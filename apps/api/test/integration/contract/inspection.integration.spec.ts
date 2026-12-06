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
  EContractSiteStatus,
  EContractStatus,
  EContractorContractRole,
  EHseActionStatus,
  EHseCorrectiveActionPriority,
  EHseInspectionResult,
  EHseInspectionRiskLevel,
  EHseInspectionStatus,
  EHseInspectionType,
  EHseOverallResult,
  EPartyType,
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
import { IncidentController } from '../../../src/modules/hse/controllers/incident.controller';
import { InspectionController } from '../../../src/modules/hse/controllers/inspection.controller';
import {
  INCIDENT_READER,
  INCIDENT_UNIT_OF_WORK,
} from '../../../src/modules/hse/interface/incident-persistence.interface';
import {
  IncidentContextFactory,
  TypeOrmIncidentReader,
} from '../../../src/modules/hse/repositories/incident-context.factory';
import { IncidentService } from '../../../src/modules/hse/services/incident.service';
import { InspectionService } from '../../../src/modules/hse/services/inspection.service';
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
import { ContractSite } from '../../../src/modules/site-operations/entities/contract-site.entity';
import { ContractTestFactory } from '../../fixtures/contract-test.factory';
import { integrationEntities } from '../database/integration-entities';
import {
  destroyPostgresTestDatabase,
  initializePostgresTestDatabase,
} from '../database/postgres-test-database';

/**
 * HSE inspections over real HTTP and PostgreSQL. The client has an HSE
 * Manager and a Finance Officer; the contractor an HSE Officer and a Site
 * Supervisor (a Project role).
 */
describe('HSE inspections (PostgreSQL)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let factory: ContractTestFactory;
  let sessions: SessionService;
  let cookieName: string;
  let contract: Contract;
  let site: ContractSite;
  let clientHse: CompanyUser;
  let clientFinance: CompanyUser;
  let contractorHse: CompanyUser;
  let siteSupervisor: CompanyUser;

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
      controllers: [IncidentController, InspectionController],
      providers: [
        { provide: ContractAccessService, useValue: access },
        {
          provide: INCIDENT_UNIT_OF_WORK,
          useValue: new TypeOrmUnitOfWork(
            dataSource,
            new IncidentContextFactory(),
          ),
        },
        {
          provide: INCIDENT_READER,
          useValue: new TypeOrmIncidentReader(dataSource.manager),
        },
        IncidentService,
        InspectionService,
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
    clientHse = member;
    contract = await factory.createAdditionalContract(client);
    await dataSource
      .getRepository(Contract)
      .update(contract.id, { status: EContractStatus.ACTIVE, timezone: 'UTC' });
    const clientParty = await factory.createAdditionalParty(contract, client);
    clientParty.partyType = EPartyType.AWARDING;
    await dataSource.getRepository(ContractParty).save(clientParty);
    await factory.createAdditionalWorkspace(contract, clientHse, 'hse');
    await factory.createAdditionalWorkspace(contract, clientHse, 'project');
    await factory.createAdditionalWorkspace(contract, clientHse, 'finance');
    await grant(clientParty, clientHse, EClientContractRole.HSE_MANAGER);
    clientFinance = await factory.createAdditionalMember(client);
    await grant(
      clientParty,
      clientFinance,
      EClientContractRole.FINANCE_OFFICER,
    );

    const { company: contractor, member: hse } =
      await factory.createCompanyMember(ECompanyRole.MEMBER);
    contractorHse = hse;
    const contractorParty = await factory.createAdditionalParty(
      contract,
      contractor,
    );
    await grant(
      contractorParty,
      contractorHse,
      EContractorContractRole.HSE_OFFICER,
    );
    siteSupervisor = await factory.createAdditionalMember(contractor);
    await grant(
      contractorParty,
      siteSupervisor,
      EContractorContractRole.CONTRACTOR_SITE_SUPERVISOR,
    );

    const sites = dataSource.getRepository(ContractSite);
    site = await sites.save(
      sites.create({
        contractId: contract.id,
        name: 'Pump station',
        siteCode: `PS-${randomUUID().slice(0, 6)}`,
        addressLine1: '1 Creek Road',
        city: 'Warri',
        stateRegion: 'Delta',
        countryCode: 'NG',
        latitudeE6: 5_500_000,
        longitudeE6: 5_700_000,
        status: EContractSiteStatus.ACTIVE,
      } as Partial<ContractSite>),
    );
  });

  afterEach(async () => {
    await dataSource.query(
      'DELETE FROM "hse_corrective_action" WHERE "contract_id" = $1',
      [contract.id],
    );
    await dataSource.query(
      'DELETE FROM "hse_inspection" WHERE "contract_id" = $1',
      [contract.id],
    );
    await dataSource.query(
      'DELETE FROM "contract_site" WHERE "contract_id" = $1',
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
      method: 'get' | 'post' | 'patch' | 'put' | 'delete',
      path: string,
      body?: object,
    ) => {
      const call = request(app.getHttpServer())
        [method](`/api/contract/hse/${path}`)
        .set('Cookie', `${cookieName}=${sessionToken}`)
        .set('X-Company-Id', member.companyId)
        .set('X-Contract-Id', contract.id);
      return body ? call.send(body) : call;
    };
    return {
      get: (path: string) => send('get', path),
      post: (path: string, body: object = {}) => send('post', path, body),
      patch: (path: string, body: object) => send('patch', path, body),
      put: (path: string, body: object) => send('put', path, body),
      delete: (path: string) => send('delete', path),
    };
  }

  const hourAgo = () => new Date(Date.now() - 3_600_000).toISOString();
  const today = () => new Date().toISOString().slice(0, 10);
  const tomorrow = () =>
    new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

  const schedule = (extra: Record<string, unknown> = {}) => ({
    contractSiteId: site.id,
    inspectionType: EHseInspectionType.SAFETY,
    scheduledDate: today(),
    ...extra,
  });

  const failing = {
    category: 'Scaffolding',
    description: 'Guard rail missing on the second lift.',
    result: EHseInspectionResult.NON_COMPLIANT,
    riskLevel: EHseInspectionRiskLevel.HIGH,
    recommendation: 'Fit guard rails before use.',
  };
  const passing = {
    category: 'PPE',
    description: 'Hard hats and boots worn.',
    result: EHseInspectionResult.COMPLIANT,
    riskLevel: EHseInspectionRiskLevel.LOW,
  };

  const completion = (extra: Record<string, unknown> = {}) => ({
    conductedAt: hourAgo(),
    overallResult: EHseOverallResult.FAIL,
    scoreBps: 7250,
    summary: 'Scaffolding needs work; PPE good.',
    ...extra,
  });

  /** An inspection the given member's side has started. */
  async function started(member: CompanyUser) {
    const inspector = await as(member);
    const scheduled = await inspector.post('inspections', schedule());
    await inspector.post(`inspections/${scheduled.body.id}/start`);
    return scheduled.body.id as string;
  }

  it('runs the client’s inspection from schedule to a verified action', async () => {
    const client = await as(clientHse);
    const scheduled = await client.post(
      'inspections',
      schedule({
        externalInspectorFirstName: 'Ngozi',
        externalInspectorLastName: 'Eze',
        externalInspectorOrganization: 'SafeWorks Ltd',
      }),
    );
    expect(scheduled.status).toBe(201);
    expect(scheduled.body).toMatchObject({
      referenceNumber: 'INS-001',
      status: EHseInspectionStatus.PENDING,
      partyType: EPartyType.AWARDING,
      siteName: 'Pump station',
      externalInspectorOrganization: 'SafeWorks Ltd',
      findings: [],
    });
    expect(scheduled.body.inspectorName).toBeTruthy();
    const id = scheduled.body.id as string;

    // The contractor doesn't see it until it is completed.
    const contractor = await as(contractorHse);
    expect((await contractor.get(`inspections/${id}`)).status).toBe(404);
    expect((await contractor.get('inspections')).body.data).toEqual([]);

    // Findings wait for the start.
    expect(
      (await client.post(`inspections/${id}/findings`, passing)).status,
    ).toBe(409);
    await client.post(`inspections/${id}/start`);
    await client.post(`inspections/${id}/findings`, passing);
    const recorded = await client.post(`inspections/${id}/findings`, failing);
    expect(
      recorded.body.findings.map((f: { itemNumber: number }) => f.itemNumber),
    ).toEqual([1, 2]);
    const findingId = recorded.body.findings[1].id as string;

    // A high-risk failure needs an action first.
    const early = await client.post(`inspections/${id}/complete`, completion());
    expect(early.status).toBe(409);
    expect(early.body.message).toMatch(/item 2/);

    // Not on a compliant finding; only to the contractor's team.
    const raise = (finding: string, assignee: string) =>
      client.post(`inspections/${id}/findings/${finding}/actions`, {
        description: 'Fit guard rails to the second lift.',
        priority: EHseCorrectiveActionPriority.HIGH,
        dueDate: tomorrow(),
        assignedToCompanyUserId: assignee,
      });
    expect(
      (await raise(recorded.body.findings[0].id, contractorHse.id)).status,
    ).toBe(400);
    expect((await raise(findingId, clientHse.id)).status).toBe(400);
    const raised = await raise(findingId, contractorHse.id);
    expect(raised.status).toBe(201);
    const actionId = raised.body.findings[1].actions[0].id as string;
    expect(raised.body.findings[1].actions[0]).toMatchObject({
      status: EHseActionStatus.OPEN,
      hseInspectionId: id,
      inspectionReference: 'INS-001',
    });
    expect(raised.body.openActionCount).toBe(1);

    const completed = await client.post(
      `inspections/${id}/complete`,
      completion(),
    );
    expect(completed.status).toBe(200);
    expect(completed.body).toMatchObject({
      status: EHseInspectionStatus.COMPLETED,
      overallResult: EHseOverallResult.FAIL,
      scoreBps: 7250,
      findingCount: 2,
      nonCompliantCount: 1,
    });

    // Now the contractor reads it and does the work; the client verifies.
    expect((await contractor.get(`inspections/${id}`)).status).toBe(200);
    const actions = await contractor.get('corrective-actions');
    expect(actions.body.data).toEqual([
      expect.objectContaining({ id: actionId, inspectionReference: 'INS-001' }),
    ]);
    const done = await contractor.post(
      `inspections/${id}/actions/${actionId}/complete`,
      { note: 'Guard rails fitted.' },
    );
    expect(done.body.findings[1].actions[0].status).toBe(
      EHseActionStatus.COMPLETED,
    );
    expect(
      (await contractor.post(`inspections/${id}/actions/${actionId}/verify`))
        .status,
    ).toBe(403);
    const verified = await client.post(
      `inspections/${id}/actions/${actionId}/verify`,
    );
    expect(verified.body.findings[1].actions[0].status).toBe(
      EHseActionStatus.VERIFIED,
    );
    expect(verified.body.openActionCount).toBe(0);

    expect((await client.get('summary')).body).toMatchObject({
      inspectionsScheduled: 0,
      failedInspections: 1,
    });
  });

  it('keeps an inspection with the side that runs it', async () => {
    const id = await started(contractorHse);
    const client = await as(clientHse);
    // The client can't see or change the contractor's open inspection.
    expect((await client.get(`inspections/${id}`)).status).toBe(404);
    expect(
      (await client.post(`inspections/${id}/findings`, passing)).status,
    ).toBe(404);
    // Only HSE roles run inspections; site and finance staff don't read them.
    expect((await (await as(siteSupervisor)).get('inspections')).status).toBe(
      403,
    );
    const finance = await as(clientFinance);
    expect((await finance.post('inspections', schedule())).status).toBe(403);

    const contractor = await as(contractorHse);
    await contractor.post(`inspections/${id}/findings`, passing);
    await contractor.post(
      `inspections/${id}/complete`,
      completion({
        overallResult: EHseOverallResult.PASS,
      }),
    );
    // Completed: the client reads it but can't change it.
    expect((await client.get(`inspections/${id}`)).body.partyType).toBe(
      EPartyType.AWARDED,
    );
    expect(
      (await client.post(`inspections/${id}/cancel`, { reason: 'No' })).status,
    ).toBe(403);
    expect(
      (await contractor.post(`inspections/${id}/cancel`, { reason: 'No' }))
        .status,
    ).toBe(409);
  });

  it('keeps findings with actions, and cancels only once actions are cancelled', async () => {
    const id = await started(clientHse);
    const client = await as(clientHse);
    const recorded = await client.post(`inspections/${id}/findings`, failing);
    const findingId = recorded.body.findings[0].id as string;
    const raised = await client.post(
      `inspections/${id}/findings/${findingId}/actions`,
      {
        description: 'Fit guard rails.',
        priority: EHseCorrectiveActionPriority.MEDIUM,
        dueDate: tomorrow(),
        assignedToCompanyUserId: contractorHse.id,
      },
    );
    const actionId = raised.body.findings[0].actions[0].id as string;

    expect(
      (await client.delete(`inspections/${id}/findings/${findingId}`)).status,
    ).toBe(409);
    expect(
      (
        await client.patch(`inspections/${id}/findings/${findingId}`, {
          ...failing,
          result: EHseInspectionResult.COMPLIANT,
        })
      ).status,
    ).toBe(409);
    expect(
      (await client.post(`inspections/${id}/cancel`, { reason: 'Rain.' }))
        .status,
    ).toBe(409);
    await client.post(`inspections/${id}/actions/${actionId}/cancel`, {
      reason: 'Raised by mistake.',
    });
    const cancelled = await client.post(`inspections/${id}/cancel`, {
      reason: 'Rain stopped the inspection.',
    });
    expect(cancelled.body).toMatchObject({
      status: EHseInspectionStatus.CANCELLED,
      cancellationReason: 'Rain stopped the inspection.',
    });
  });

  it('keeps a completed inspection and its findings fixed in the database itself', async () => {
    const id = await started(contractorHse);
    const contractor = await as(contractorHse);
    await contractor.post(`inspections/${id}/findings`, passing);
    await contractor.post(
      `inspections/${id}/complete`,
      completion({ overallResult: EHseOverallResult.PASS }),
    );
    await expect(
      dataSource.query(
        `UPDATE "hse_inspection" SET "summary" = 'Edited' WHERE "id" = $1`,
        [id],
      ),
    ).rejects.toThrow(/completed or cancelled inspection/);
    await expect(
      dataSource.query(
        `UPDATE "hse_inspection_finding" SET "category" = 'X' WHERE "hse_inspection_id" = $1`,
        [id],
      ),
    ).rejects.toThrow(/in progress/);
  });

  it('refuses future completion times and lone organisations', async () => {
    const client = await as(clientHse);
    expect(
      (
        await client.post(
          'inspections',
          schedule({ externalInspectorOrganization: 'Inspectorate' }),
        )
      ).status,
    ).toBe(400);
    const id = await started(clientHse);
    await client.post(`inspections/${id}/findings`, passing);
    expect(
      (
        await client.post(
          `inspections/${id}/complete`,
          completion({
            conductedAt: new Date(Date.now() + 86_400_000).toISOString(),
          }),
        )
      ).status,
    ).toBe(400);
  });
});
