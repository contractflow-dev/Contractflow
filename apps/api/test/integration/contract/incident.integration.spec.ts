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
  EHseIncidentPersonInvolvement,
  EHseIncidentStatus,
  EHseIncidentType,
  EHseSeverity,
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
import {
  INCIDENT_READER,
  INCIDENT_UNIT_OF_WORK,
} from '../../../src/modules/hse/interface/incident-persistence.interface';
import {
  IncidentContextFactory,
  TypeOrmIncidentReader,
} from '../../../src/modules/hse/repositories/incident-context.factory';
import { IncidentService } from '../../../src/modules/hse/services/incident.service';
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
 * HSE incidents over real HTTP and PostgreSQL. The client has an HSE Manager
 * and a Finance Officer; the contractor an HSE Officer and a Site
 * Supervisor (a Project role).
 */
describe('HSE incidents (PostgreSQL)', () => {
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
      controllers: [IncidentController],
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
      'DELETE FROM "hse_incident" WHERE "contract_id" = $1',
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
      method: 'get' | 'post' | 'patch' | 'put',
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
    };
  }

  const hourAgo = () => new Date(Date.now() - 3_600_000).toISOString();
  const tomorrow = () =>
    new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

  const report = (extra: Record<string, unknown> = {}) => ({
    contractSiteId: site.id,
    incidentType: EHseIncidentType.ACCIDENT,
    severity: EHseSeverity.MAJOR,
    occurredAt: hourAgo(),
    locationDetail: 'Pump house, east wall',
    description: 'A worker slipped on wet steps and hurt his wrist.',
    immediateActionTaken: 'First aid; area cordoned off.',
    ...extra,
  });

  /** An incident under investigation with its cause recorded. */
  async function investigated(extra: Record<string, unknown> = {}) {
    const contractor = await as(contractorHse);
    const incident = (await contractor.post('incidents', report(extra))).body;
    await contractor.post(`incidents/${incident.id}/investigate`);
    await contractor.patch(`incidents/${incident.id}`, {
      rootCause: 'No anti-slip strips on the steps.',
      investigationSummary: 'Strips fitted; toolbox talk held.',
      lostTimeDays: 2,
    });
    return incident as { id: string };
  }

  it('runs an incident from report to closure', async () => {
    const supervisor = await as(siteSupervisor);
    const reported = await supervisor.post('incidents', report());
    expect(reported.status).toBe(201);
    expect(reported.body).toMatchObject({
      referenceNumber: 'INC-001',
      status: EHseIncidentStatus.REPORTED,
      siteName: 'Pump station',
      people: null, // a Project role sees no people
    });
    const id = reported.body.id as string;

    const contractor = await as(contractorHse);
    await contractor.post(`incidents/${id}/investigate`);
    await contractor.patch(`incidents/${id}`, {
      rootCause: 'No anti-slip strips on the steps.',
      investigationSummary: 'Strips fitted; toolbox talk held.',
      lostTimeDays: 2,
    });
    const people = await contractor.put(`incidents/${id}/people`, {
      people: [
        {
          firstName: 'Musa',
          lastName: 'Bello',
          involvement: EHseIncidentPersonInvolvement.INJURED_PERSON,
          injuryDescription: 'Sprained left wrist',
        },
      ],
    });
    expect(people.body.people).toEqual([
      expect.objectContaining({
        firstName: 'Musa',
        injuryDescription: 'Sprained left wrist',
      }),
    ]);
    // Site staff never see the people involved.
    expect((await supervisor.get(`incidents/${id}`)).body.people).toBeNull();

    const action = await contractor.post(`incidents/${id}/actions`, {
      description: 'Fit anti-slip strips to all pump-house steps.',
      priority: EHseCorrectiveActionPriority.HIGH,
      dueDate: tomorrow(),
      assignedToCompanyUserId: siteSupervisor.id,
    });
    expect(action.status).toBe(201);
    const actionId = action.body.actions[0].id as string;
    expect(action.body.actions[0]).toMatchObject({
      status: EHseActionStatus.OPEN,
      incidentReference: 'INC-001',
      isOverdue: false,
    });
    expect(action.body.actions[0].assigneeName).toBeTruthy();

    expect((await contractor.post(`incidents/${id}/submit`)).status).toBe(409);
    await contractor.post(`corrective-actions/${actionId}/complete`, {
      note: 'Strips fitted on 14 steps.',
    });
    const submitted = await contractor.post(`incidents/${id}/submit`);
    expect(submitted.body.status).toBe(EHseIncidentStatus.AWAITING_CLOSURE);

    const client = await as(clientHse);
    expect((await client.post(`incidents/${id}/close`, {})).status).toBe(409);
    await client.post(`corrective-actions/${actionId}/verify`);
    const closed = await client.post(`incidents/${id}/close`, {
      note: 'Checked on site.',
    });
    expect(closed.body).toMatchObject({
      status: EHseIncidentStatus.CLOSED,
      closureNote: 'Checked on site.',
    });
    expect((await client.get('summary')).body).toMatchObject({
      openIncidents: 0,
      lostTimeDays: 2,
    });
  });

  it('returns an action, which sends a waiting incident back to the investigation', async () => {
    const incident = await investigated();
    const contractor = await as(contractorHse);
    const raised = await contractor.post(`incidents/${incident.id}/actions`, {
      description: 'Add a handrail.',
      priority: EHseCorrectiveActionPriority.MEDIUM,
      dueDate: tomorrow(),
      assignedToCompanyUserId: contractorHse.id,
    });
    const actionId = raised.body.actions[0].id as string;
    await contractor.post(`corrective-actions/${actionId}/complete`, {
      note: 'Done.',
    });
    await contractor.post(`incidents/${incident.id}/submit`);
    const client = await as(clientHse);
    const returned = await client.post(
      `corrective-actions/${actionId}/return`,
      { reason: 'The handrail is loose.' },
    );
    expect(returned.body).toMatchObject({
      status: EHseIncidentStatus.UNDER_INVESTIGATION,
      returnReason: 'The handrail is loose.',
    });
    expect(returned.body.actions[0]).toMatchObject({
      status: EHseActionStatus.OPEN,
      returnReason: 'The handrail is loose.',
      completionNote: null,
    });
  });

  it('keeps a notifiable incident open until the authority is recorded', async () => {
    const incident = await investigated({ isNotifiable: true });
    const contractor = await as(contractorHse);
    await contractor.post(`incidents/${incident.id}/submit`);
    const client = await as(clientHse);
    expect(
      (await client.post(`incidents/${incident.id}/close`, {})).body.message,
    ).toMatch(/notifiable/);
    await client.post(`incidents/${incident.id}/return`, {
      reason: 'Record the report to the inspectorate.',
    });
    expect(
      (
        await contractor.patch(`incidents/${incident.id}`, {
          authorityNotifiedAt: hourAgo(),
        })
      ).status,
    ).toBe(400); // the authority's name is needed too
    await contractor.patch(`incidents/${incident.id}`, {
      authorityNotifiedAt: hourAgo(),
      authorityName: 'Factory Inspectorate',
      authorityReference: 'FI-2027-118',
    });
    await contractor.post(`incidents/${incident.id}/submit`);
    expect(
      (await client.post(`incidents/${incident.id}/close`, {})).body.status,
    ).toBe(EHseIncidentStatus.CLOSED);
  });

  it('keeps each step with its side and role', async () => {
    // Finance roles can neither report nor read.
    const finance = await as(clientFinance);
    expect((await finance.post('incidents', report())).status).toBe(403);
    expect((await finance.get('incidents')).status).toBe(403);
    expect((await finance.get('sites')).status).toBe(403);
    // Site staff and HSE roles see the open sites to report on.
    expect((await (await as(siteSupervisor)).get('sites')).body).toEqual([
      { id: site.id, name: 'Pump station' },
    ]);

    const client = await as(clientHse);
    const reported = (await client.post('incidents', report())).body;
    // The client's HSE Manager reports, but doesn't investigate.
    expect(
      (await client.post(`incidents/${reported.id}/investigate`)).status,
    ).toBe(403);
    // Site staff report but can't use the HSE workspace's own reads.
    const supervisor = await as(siteSupervisor);
    expect((await supervisor.get('summary')).status).toBe(403);
    expect((await supervisor.get('corrective-actions')).status).toBe(403);
    // The contractor can't close.
    const contractor = await as(contractorHse);
    await contractor.post(`incidents/${reported.id}/investigate`);
    expect(
      (await contractor.post(`incidents/${reported.id}/close`, {})).status,
    ).toBe(403);
  });

  it('refuses future incidents, past due dates and outside assignees', async () => {
    const contractor = await as(contractorHse);
    expect(
      (
        await contractor.post(
          'incidents',
          report({
            occurredAt: new Date(Date.now() + 86_400_000).toISOString(),
          }),
        )
      ).status,
    ).toBe(400);
    const incident = await investigated();
    const action = (dueDate: string, assignee: string) =>
      contractor.post(`incidents/${incident.id}/actions`, {
        description: 'Something',
        priority: EHseCorrectiveActionPriority.LOW,
        dueDate,
        assignedToCompanyUserId: assignee,
      });
    expect((await action('2020-01-01', contractorHse.id)).status).toBe(400);
    // A member of the client's company isn't the contractor's to assign.
    expect((await action(tomorrow(), clientHse.id)).status).toBe(400);
  });

  it('keeps a closed incident and its people fixed in the database itself', async () => {
    const incident = await investigated();
    const contractor = await as(contractorHse);
    await contractor.put(`incidents/${incident.id}/people`, {
      people: [
        {
          firstName: 'Ada',
          lastName: 'Obi',
          involvement: EHseIncidentPersonInvolvement.WITNESS,
        },
      ],
    });
    await contractor.post(`incidents/${incident.id}/submit`);
    await (await as(clientHse)).post(`incidents/${incident.id}/close`, {});
    await expect(
      dataSource.query(
        `UPDATE "hse_incident" SET "description" = 'Edited' WHERE "id" = $1`,
        [incident.id],
      ),
    ).rejects.toThrow(/closed incident/);
    await expect(
      dataSource.query(
        `UPDATE "hse_incident_person" SET "first_name" = 'X' WHERE "hse_incident_id" = $1`,
        [incident.id],
      ),
    ).rejects.toThrow(/closed incident/);
  });
});
