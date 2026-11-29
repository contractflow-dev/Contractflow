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
  EDocumentCategory,
  EDocumentStatus,
  EDocumentUploadStatus,
  EDocumentVisibility,
  EEquipmentCondition,
  EPartyType,
  ESiteDailyLogStatus,
  EWeatherCondition,
  type ContractRole,
  type SiteDailyLogDetail,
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
import { DocumentVersion } from '../../../src/modules/cross-cutting/entities/document-version.entity';
import { Document } from '../../../src/modules/cross-cutting/entities/document.entity';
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
import { DailyLogController } from '../../../src/modules/site-operations/controllers/daily-log.controller';
import { ContractSite } from '../../../src/modules/site-operations/entities/contract-site.entity';
import {
  DAILY_LOG_READER,
  DAILY_LOG_UNIT_OF_WORK,
} from '../../../src/modules/site-operations/interface/daily-log-persistence.interface';
import {
  DailyLogContextFactory,
  TypeOrmDailyLogReader,
} from '../../../src/modules/site-operations/repositories/daily-log-context.factory';
import { DailyLogService } from '../../../src/modules/site-operations/services/daily-log.service';
import { ContractTestFactory } from '../../fixtures/contract-test.factory';
import { integrationEntities } from '../database/integration-entities';
import { installPostgresFailureTrigger } from '../database/postgres-failure-trigger';
import {
  destroyPostgresTestDatabase,
  initializePostgresTestDatabase,
} from '../database/postgres-test-database';

/**
 * Daily site logs over real HTTP and PostgreSQL: guards, validation, access,
 * the Unit of Work, the partial unique indexes and the immutability triggers.
 * The contract runs in UTC from three days ago.
 */
describe('Daily site logs (PostgreSQL)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let factory: ContractTestFactory;
  let sessions: SessionService;
  let cookieName: string;

  let contract: Contract;
  let site: ContractSite;
  let manager: CompanyUser;
  let lead: CompanyUser;
  let supervisor: CompanyUser;
  let contractorFinance: CompanyUser;
  const documentIds: string[] = [];
  const day = (offset: number) =>
    new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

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
      controllers: [DailyLogController],
      providers: [
        { provide: ContractAccessService, useValue: access },
        {
          provide: DAILY_LOG_UNIT_OF_WORK,
          useValue: new TypeOrmUnitOfWork(
            dataSource,
            new DailyLogContextFactory(),
          ),
        },
        {
          provide: DAILY_LOG_READER,
          useValue: new TypeOrmDailyLogReader(dataSource.manager),
        },
        DailyLogService,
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
    manager = member;
    contract = await factory.createAdditionalContract(client);
    await dataSource.getRepository(Contract).update(contract.id, {
      status: EContractStatus.ACTIVE,
      timezone: 'UTC',
      startDate: new Date(`${day(-3)}T00:00:00.000Z`),
      endDate: new Date(`${day(300)}T00:00:00.000Z`),
      revisedEndDate: null,
    });
    const clientParty = await factory.createAdditionalParty(contract, client);
    clientParty.partyType = EPartyType.AWARDING;
    await dataSource.getRepository(ContractParty).save(clientParty);
    await factory.createAdditionalWorkspace(contract, manager, 'project');
    await grant(
      clientParty,
      manager,
      EClientContractRole.CLIENT_PROJECT_MANAGER,
    );

    const { company: contractor, member: projectLead } =
      await factory.createCompanyMember(ECompanyRole.MEMBER);
    lead = projectLead;
    const contractorParty = await factory.createAdditionalParty(
      contract,
      contractor,
    );
    await grant(
      contractorParty,
      lead,
      EContractorContractRole.CONTRACTOR_PROJECT_LEAD,
    );
    supervisor = await factory.createAdditionalMember(contractor);
    await grant(
      contractorParty,
      supervisor,
      EContractorContractRole.CONTRACTOR_SITE_SUPERVISOR,
    );
    contractorFinance = await factory.createAdditionalMember(contractor);
    await grant(
      contractorParty,
      contractorFinance,
      EContractorContractRole.FINANCE_OFFICER,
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
        createdAt: new Date(`${day(-3)}T00:00:00.000Z`),
      } as Partial<ContractSite>),
    );
  });

  afterEach(async () => {
    await dataSource.query(
      'DELETE FROM "site_daily_log" WHERE "contract_id" = $1',
      [contract.id],
    );
    // Sites don't follow their contract on delete.
    await dataSource.query(
      'DELETE FROM "contract_site" WHERE "contract_id" = $1',
      [contract.id],
    );
    if (documentIds.length) {
      await dataSource.query(
        'DELETE FROM "document_version" WHERE "document_id" = ANY($1)',
        [documentIds],
      );
      await dataSource.query('DELETE FROM "document" WHERE "id" = ANY($1)', [
        documentIds,
      ]);
      documentIds.length = 0;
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

  async function photo(owner: CompanyUser): Promise<string> {
    const documents = dataSource.getRepository(Document);
    const document = await documents.save(
      documents.create({
        contractId: contract.id,
        ownerCompanyId: owner.companyId,
        title: 'Site photos',
        documentNumber: `PH-${randomUUID().slice(0, 8)}`,
        category: EDocumentCategory.REPORT,
        visibility: EDocumentVisibility.PUBLIC,
        status: EDocumentStatus.VALID,
        deletedAt: null,
        deletedById: null,
      }),
    );
    documentIds.push(document.id);
    const versions = dataSource.getRepository(DocumentVersion);
    await versions.save(
      versions.create({
        documentId: document.id,
        versionNumber: 1,
        storageKey: `test/${document.id}/1`,
        fileName: 'photos.zip',
        mimeType: 'application/zip',
        sizeBytes: 1024,
        checksumSha256: 'b'.repeat(64),
        changeNote: '',
        uploadedById: owner.id,
        uploadedAt: new Date(),
        uploadStatus: EDocumentUploadStatus.AVAILABLE,
        storageProvider: 's3',
        storageBucket: 'integration',
        storageVersionId: null,
        uploadExpiresAt: null,
        failureReason: null,
      }),
    );
    return document.id;
  }

  const body = (logDate: string, extra: Record<string, unknown> = {}) => ({
    contractSiteId: site.id,
    logDate,
    weatherCondition: EWeatherCondition.CLEAR,
    temperatureCelsius: 31,
    weatherDelayMinutes: 0,
    delayMinutes: 45,
    delayCause: 'Crane arrived late.',
    workPerformed: 'Poured the pump base.',
    labour: [
      { trade: 'Welders', workerCount: 4, minutesWorked: 480, remarks: null },
    ],
    equipment: [
      {
        equipmentName: 'Crane',
        equipmentTag: 'CR-1',
        quantity: 1,
        minutesOperated: 300,
        minutesIdle: 60,
        condition: EEquipmentCondition.GOOD,
        remarks: null,
      },
    ],
    visitors: [
      {
        firstName: 'Ada',
        lastName: 'Okafor',
        organization: 'Client',
        purpose: 'Inspection',
        timeIn: '09:00',
        timeOut: '11:30',
      },
    ],
    ...extra,
  });

  it('drafts, submits and shows a log to the client, with its lines', async () => {
    const supervisorApi = await as(supervisor);
    const created = await supervisorApi.post('daily-logs', {
      ...body(day(-1)),
      attachments: [{ documentId: await photo(supervisor) }],
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      status: ESiteDailyLogStatus.DRAFT,
      version: 1,
      workerCount: 4,
      labourMinutes: 1920,
    });
    // The client doesn't see a draft.
    const pm = await as(manager);
    expect((await pm.get(`daily-logs/${created.body.id}`)).status).toBe(404);

    const submitted = await supervisorApi.post(
      `daily-logs/${created.body.id}/submit`,
    );
    expect(submitted.status).toBe(200);
    const read = await pm.get(`daily-logs/${created.body.id}`);
    expect(read.status).toBe(200);
    const detail = read.body as SiteDailyLogDetail;
    expect(detail.status).toBe(ESiteDailyLogStatus.SUBMITTED);
    expect(detail.visitors).toEqual([
      {
        firstName: 'Ada',
        lastName: 'Okafor',
        organization: 'Client',
        purpose: 'Inspection',
        timeIn: '09:00',
        timeOut: '11:30',
      },
    ]);
    expect(detail.equipment[0]).toMatchObject({
      equipmentName: 'Crane',
      minutesOperated: 300,
    });
    expect(detail.attachments).toHaveLength(1);
    // The client can't write logs.
    expect((await pm.post('daily-logs', body(day(0)))).status).toBe(403);
    // Nor can a contractor member without a Project role.
    expect(
      (await (await as(contractorFinance)).post('daily-logs', body(day(0))))
        .status,
    ).toBe(403);
  });

  it('keeps one log per site and day, and refuses the future', async () => {
    const leadApi = await as(lead);
    expect((await leadApi.post('daily-logs', body(day(-1)))).status).toBe(201);
    expect((await leadApi.post('daily-logs', body(day(-1)))).status).toBe(409);
    expect((await leadApi.post('daily-logs', body(day(1)))).status).toBe(400);
    expect((await leadApi.post('daily-logs', body(day(-10)))).status).toBe(400);
  });

  it('corrects a submitted log with a new version, keeping the original', async () => {
    const leadApi = await as(lead);
    const original = (await leadApi.post('daily-logs', body(day(-2)))).body;
    await leadApi.post(`daily-logs/${original.id}/submit`);
    expect(
      (
        await leadApi.patch(`daily-logs/${original.id}`, {
          workPerformed: 'Changed',
        })
      ).status,
    ).toBe(409);

    const correction = await leadApi.post(
      `daily-logs/${original.id}/corrections`,
      { reason: 'Wrong worker count.' },
    );
    expect(correction.status).toBe(201);
    expect(correction.body).toMatchObject({
      version: 2,
      supersedesLogId: original.id,
      status: ESiteDailyLogStatus.DRAFT,
    });
    // The copy carries the lines.
    expect(correction.body.labour).toHaveLength(1);
    expect(
      (
        await leadApi.post(`daily-logs/${original.id}/corrections`, {
          reason: 'Again',
        })
      ).status,
    ).toBe(409);

    await leadApi.patch(`daily-logs/${correction.body.id}`, {
      labour: [
        { trade: 'Welders', workerCount: 6, minutesWorked: 480, remarks: null },
      ],
    });
    expect(
      (await leadApi.post(`daily-logs/${correction.body.id}/submit`)).status,
    ).toBe(200);

    const versions = (
      await (await as(manager)).get(`daily-logs/${correction.body.id}`)
    ).body.versions;
    expect(
      versions.map(
        ({ version, status }: { version: number; status: string }) => [
          version,
          status,
        ],
      ),
    ).toEqual([
      [1, ESiteDailyLogStatus.SUPERSEDED],
      [2, ESiteDailyLogStatus.SUBMITTED],
    ]);
    const [kept] = (await dataSource.query(
      `SELECT COUNT(*)::int AS workers FROM "site_daily_log_labour" WHERE "site_daily_log_id" = $1 AND "worker_count" = 4`,
      [original.id],
    )) as Array<{ workers: number }>;
    expect(kept.workers).toBe(1);
  });

  it('flags every day with no submitted log on the calendar', async () => {
    const leadApi = await as(lead);
    const log = (await leadApi.post('daily-logs', body(day(-2)))).body;
    await leadApi.post(`daily-logs/${log.id}/submit`);
    const calendar = await (
      await as(manager)
    ).get(`daily-logs/calendar?fromDay=${day(-3)}&toDay=${day(1)}`);
    expect(calendar.status).toBe(200);
    const missing = calendar.body.days
      .filter(({ missing }: { missing: boolean }) => missing)
      .map(({ logDate }: { logDate: string }) => logDate);
    expect(missing).toEqual([day(-3), day(-1), day(0)]);
    expect(calendar.body.missingCount).toBe(3);
  });

  it('copies the previous submitted day’s labour and equipment forward', async () => {
    const leadApi = await as(lead);
    const log = (await leadApi.post('daily-logs', body(day(-2)))).body;
    await leadApi.post(`daily-logs/${log.id}/submit`);
    const copy = await leadApi.get(
      `daily-logs/copy-forward?contractSiteId=${site.id}&logDate=${day(-1)}`,
    );
    expect(copy.body).toMatchObject({ fromLogId: log.id, fromDay: day(-2) });
    expect(copy.body.labour).toEqual([
      { trade: 'Welders', workerCount: 4, minutesWorked: 480, remarks: null },
    ]);
    expect(copy.body.equipment).toHaveLength(1);
  });

  it('discards a draft but never a submitted log', async () => {
    const leadApi = await as(lead);
    const draft = (await leadApi.post('daily-logs', body(day(-1)))).body;
    expect((await leadApi.delete(`daily-logs/${draft.id}`)).status).toBe(204);
    const again = (await leadApi.post('daily-logs', body(day(-1)))).body;
    await leadApi.post(`daily-logs/${again.id}/submit`);
    expect((await leadApi.delete(`daily-logs/${again.id}`)).status).toBe(409);
  });

  it('refuses any change to a submitted log in the database itself', async () => {
    const leadApi = await as(lead);
    const log = (await leadApi.post('daily-logs', body(day(-1)))).body;
    await leadApi.post(`daily-logs/${log.id}/submit`);
    await expect(
      dataSource.query(
        `UPDATE "site_daily_log" SET "work_performed" = 'x' WHERE "id" = $1`,
        [log.id],
      ),
    ).rejects.toThrow(/can't change/);
    await expect(
      dataSource.query(
        `UPDATE "site_daily_log_labour" SET "worker_count" = 9 WHERE "site_daily_log_id" = $1`,
        [log.id],
      ),
    ).rejects.toThrow(/can't change/);
  });

  it('rolls back a submission whose activity entry fails', async () => {
    const leadApi = await as(lead);
    const log = (await leadApi.post('daily-logs', body(day(-1)))).body;
    const remove = await installPostgresFailureTrigger(dataSource, {
      table: 'activity_log',
      contractId: contract.id,
      marker: 'site_log.submitted',
      column: 'action',
    });
    try {
      expect((await leadApi.post(`daily-logs/${log.id}/submit`)).status).toBe(
        500,
      );
    } finally {
      await remove();
    }
    const [row] = (await dataSource.query(
      `SELECT "status"::text AS status FROM "site_daily_log" WHERE "id" = $1`,
      [log.id],
    )) as Array<{ status: string }>;
    expect(row.status).toBe(ESiteDailyLogStatus.DRAFT);
  });
});
