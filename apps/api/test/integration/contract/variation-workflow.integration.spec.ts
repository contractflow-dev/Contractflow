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
  EContractorContractRole,
  EContractStatus,
  EContractVariationCategory,
  EContractVariationStatus,
  EDocumentCategory,
  EDocumentStatus,
  EDocumentUploadStatus,
  EDocumentVisibility,
  EPartyType,
  EVariationDecision,
  type ContractRole,
  type ContractVariationDetail,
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
import { DocumentService } from '../../../src/modules/cross-cutting/services/document.service';
import { VariationController } from '../../../src/modules/delivery/controllers/variation.controller';
import {
  VARIATION_WORKFLOW_READER,
  VARIATION_WORKFLOW_UNIT_OF_WORK,
} from '../../../src/modules/delivery/interface/variation-workflow-persistence.interface';
import {
  TypeOrmVariationWorkflowReader,
  VariationWorkflowContextFactory,
} from '../../../src/modules/delivery/repositories/variation-workflow-context.factory';
import { VariationWorkflowService } from '../../../src/modules/delivery/services/variation-workflow.service';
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
import { installPostgresFailureTrigger } from '../database/postgres-failure-trigger';
import {
  destroyPostgresTestDatabase,
  initializePostgresTestDatabase,
} from '../database/postgres-test-database';

/**
 * Contract variations over real HTTP and PostgreSQL: guards, validation,
 * ContractAccessService, the Unit of Work, row locks, the history tables and
 * the database's own rules.
 *
 * A contract worth ₦450,000,000 (10% is ₦45,000,000) ending 30 November 2027,
 * between a client (Client Project Manager, Company Administrator) and a
 * contractor (Contractor Project Lead, its own Company Administrator).
 */
describe('Contract variations (PostgreSQL)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let factory: ContractTestFactory;
  let sessions: SessionService;
  let cookieName: string;

  let client: Company;
  let contractor: Company;
  let contract: Contract;
  let clientParty: ContractParty;
  let contractorParty: ContractParty;
  let manager: CompanyUser;
  let clientAdmin: CompanyUser;
  let lead: CompanyUser;
  let contractorAdmin: CompanyUser;
  let outsider: CompanyUser;
  const documentIds: string[] = [];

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
      controllers: [VariationController],
      providers: [
        { provide: ContractAccessService, useValue: access },
        {
          provide: VARIATION_WORKFLOW_UNIT_OF_WORK,
          useValue: new TypeOrmUnitOfWork(
            dataSource,
            new VariationWorkflowContextFactory(),
          ),
        },
        {
          provide: VARIATION_WORKFLOW_READER,
          useValue: new TypeOrmVariationWorkflowReader(dataSource.manager),
        },
        VariationWorkflowService,
        // Signing a download needs object storage; the link itself isn't tested here.
        {
          provide: DocumentService,
          useValue: {
            createAttachedDownloadUrl: async (
              _scope: unknown,
              _actor: unknown,
              documentId: string,
            ) => ({
              url: `https://signed.test/${documentId}`,
            }),
          },
        },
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
    ({ company: client, member: manager } = await factory.createCompanyMember(
      ECompanyRole.MEMBER,
    ));
    contract = await factory.createAdditionalContract(client);
    await dataSource.getRepository(Contract).update(contract.id, {
      status: EContractStatus.ACTIVE,
      originalValueMinor: '45000000000',
      currentValueMinor: '45000000000',
      endDate: new Date('2027-11-30T00:00:00.000Z'),
      revisedEndDate: null,
    });
    clientParty = await factory.createAdditionalParty(contract, client);
    clientParty.partyType = EPartyType.AWARDING;
    await dataSource.getRepository(ContractParty).save(clientParty);
    await factory.createAdditionalWorkspace(contract, manager, 'project');
    await grant(
      clientParty,
      manager,
      EClientContractRole.CLIENT_PROJECT_MANAGER,
    );
    clientAdmin = await factory.createAdditionalMember(
      client,
      ECompanyRole.COMPANY_ADMIN,
    );

    ({ company: contractor, member: lead } = await factory.createCompanyMember(
      ECompanyRole.MEMBER,
    ));
    contractorParty = await factory.createAdditionalParty(contract, contractor);
    await grant(
      contractorParty,
      lead,
      EContractorContractRole.CONTRACTOR_PROJECT_LEAD,
    );
    contractorAdmin = await factory.createAdditionalMember(
      contractor,
      ECompanyRole.COMPANY_ADMIN,
    );
    ({ member: outsider } = await factory.createCompanyMember(
      ECompanyRole.COMPANY_ADMIN,
    ));
  });

  afterEach(async () => {
    await dataSource.query(
      'DELETE FROM "contract_variation" WHERE "contract_id" = $1',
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

  // --- Helpers ---------------------------------------------------------------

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
    const cookie = `${cookieName}=${sessionToken}`;
    const send = (
      method: 'get' | 'post' | 'patch',
      path: string,
      body?: object,
    ) => {
      const call = request(app.getHttpServer())
        [method](`/api/contract/${path}`)
        .set('Cookie', cookie)
        .set('X-Company-Id', member.companyId)
        .set('X-Contract-Id', contract.id);
      return body ? call.send(body) : call;
    };
    return {
      get: (path: string) => send('get', path),
      post: (path: string, body: object = {}) => send('post', path, body),
      patch: (path: string, body: object) => send('patch', path, body),
    };
  }

  async function supportingDocument(owner: CompanyUser): Promise<string> {
    const documents = dataSource.getRepository(Document);
    const document = await documents.save(
      documents.create({
        contractId: contract.id,
        ownerCompanyId: owner.companyId,
        title: 'Ground survey',
        documentNumber: `SV-${randomUUID().slice(0, 8)}`,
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
        fileName: 'survey.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1024,
        checksumSha256: 'a'.repeat(64),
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

  /** A submitted variation raised by the Contractor Project Lead. */
  async function submitted(
    overrides: Record<string, unknown> = {},
  ): Promise<ContractVariationDetail> {
    const documentId = await supportingDocument(lead);
    const contractorApi = await as(lead);
    const created = await contractorApi.post('variations', {
      title: 'Additional drainage',
      description: 'Drainage along the access road.',
      justification: 'The ground survey found standing water.',
      category: EContractVariationCategory.COMBINED,
      amountDeltaMinor: '3000000000',
      timeAdjustmentDays: 30,
      evidence: [{ documentId }],
      ...overrides,
    });
    expect(created.status).toBe(201);
    const response = await contractorApi.post(
      `variations/${created.body.id}/submit`,
    );
    expect(response.status).toBe(200);
    return response.body as ContractVariationDetail;
  }

  async function contractRow() {
    const [row] = (await dataSource.query(
      `SELECT "original_value_minor" AS original, "current_value_minor" AS current,
              "end_date"::text AS "endDate", "revised_end_date"::text AS revised
         FROM "contract" WHERE "id" = $1`,
      [contract.id],
    )) as Array<{
      original: string;
      current: string;
      endDate: string;
      revised: string | null;
    }>;
    return row;
  }

  // --- Tests -------------------------------------------------------------------

  it('runs a below-threshold variation to approval and applies it', async () => {
    const variation = await submitted();
    expect(variation).toMatchObject({
      referenceNumber: 'VAR-001',
      requiresSecondApproval: false,
    });
    const pm = await as(manager);
    expect(
      (await pm.post(`variations/${variation.id}/review`)).body.status,
    ).toBe(EContractVariationStatus.UNDER_REVIEW);
    const decided = await pm.post(`variations/${variation.id}/decision`, {
      decision: EVariationDecision.APPROVED,
      reason: 'Needed to keep the road dry.',
    });
    expect(decided.status).toBe(200);
    expect(decided.body.status).toBe(EContractVariationStatus.APPROVED);
    expect(await contractRow()).toEqual({
      original: '45000000000',
      current: '48000000000',
      endDate: '2027-11-30',
      revised: '2027-12-30',
    });

    const history = await pm.get(`variations/${variation.id}/history`);
    expect(
      history.body.map(({ action }: { action: string }) => action),
    ).toEqual([
      'created',
      'submitted',
      'review_started',
      'initial_approved',
      'contract_value_adjusted',
      'end_date_revised',
      'approved',
    ]);
    const activity = (await dataSource.query(
      `SELECT "action" FROM "activity_log" WHERE "contract_id" = $1 ORDER BY "occurred_at", "id"`,
      [contract.id],
    )) as Array<{ action: string }>;
    expect(activity.map(({ action }) => action)).toEqual(
      expect.arrayContaining([
        'variation.approved',
        'contract.value_adjusted',
        'contract.end_date_revised',
      ]),
    );
    const summary = await pm.get('variations/summary');
    expect(summary.body).toMatchObject({
      approvedCount: 1,
      pendingCount: 0,
      currentValueMinor: '48000000000',
    });
  });

  it('needs the client Company Administrator’s second approval at 10%', async () => {
    const variation = await submitted({
      category: EContractVariationCategory.COST,
      amountDeltaMinor: '4500000000',
      timeAdjustmentDays: 0,
    });
    expect(variation.requiresSecondApproval).toBe(true);
    const first = await (
      await as(manager)
    ).post(`variations/${variation.id}/decision`, {
      decision: EVariationDecision.APPROVED,
      reason: 'Justified.',
    });
    expect(first.body.status).toBe(
      EContractVariationStatus.PENDING_SECOND_APPROVAL,
    );
    expect((await contractRow()).current).toBe('45000000000');

    const admin = await as(clientAdmin);
    const queue = await admin.get('variation-approvals');
    expect(queue.status).toBe(200);
    expect(queue.body.data.map(({ id }: { id: string }) => id)).toEqual([
      variation.id,
    ]);
    const evidenceId = (await admin.get(`variation-approvals/${variation.id}`))
      .body.evidence[0].id;
    const link = await admin.post(
      `variation-approvals/${variation.id}/evidence/${evidenceId}/download-url`,
    );
    expect(link.status).toBe(200);
    // The second approver has no Project workspace.
    expect((await admin.get('variations')).status).toBe(403);

    const second = await admin.post(
      `variation-approvals/${variation.id}/decision`,
      {
        decision: EVariationDecision.APPROVED,
        reason: 'Board agreed.',
      },
    );
    expect(second.status).toBe(200);
    expect(second.body.status).toBe(EContractVariationStatus.APPROVED);
    expect((await contractRow()).current).toBe('49500000000');
    const approvals = (await dataSource.query(
      `SELECT "step", "decided_by_id" AS "by" FROM "contract_variation_approval" WHERE "variation_id" = $1 ORDER BY "step"`,
      [variation.id],
    )) as Array<{ step: string; by: string }>;
    expect(approvals).toEqual([
      { step: 'initial', by: manager.id },
      { step: 'second', by: clientAdmin.id },
    ]);
  });

  it('asks for more information, takes the answer, and a rejection changes nothing', async () => {
    const variation = await submitted();
    const pm = await as(manager);
    const contractorApi = await as(lead);
    expect(
      (
        await pm.post(`variations/${variation.id}/request-information`, {
          reason: 'Send the drawings.',
        })
      ).body.status,
    ).toBe(EContractVariationStatus.MORE_INFORMATION_REQUIRED);
    expect(
      (
        await contractorApi.patch(`variations/${variation.id}`, {
          amountDeltaMinor: '2500000000',
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await contractorApi.post(`variations/${variation.id}/resubmit`, {
          response: 'Drawings attached.',
        })
      ).body.status,
    ).toBe(EContractVariationStatus.RESUBMITTED);
    const rejected = await pm.post(`variations/${variation.id}/decision`, {
      decision: EVariationDecision.REJECTED,
      reason: 'Within the original scope.',
    });
    expect(rejected.body.status).toBe(EContractVariationStatus.REJECTED);
    expect(await contractRow()).toMatchObject({
      current: '45000000000',
      revised: null,
    });
  });

  it('applies one of two concurrent decisions, once', async () => {
    const variation = await submitted();
    const pm = await as(manager);
    const decision = {
      decision: EVariationDecision.APPROVED,
      reason: 'Approved.',
    };
    const results = await Promise.all([
      pm.post(`variations/${variation.id}/decision`, decision),
      pm.post(`variations/${variation.id}/decision`, decision),
    ]);
    expect(results.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect((await contractRow()).current).toBe('48000000000');
    const [{ count }] = (await dataSource.query(
      `SELECT COUNT(*)::int AS count FROM "contract_variation_approval" WHERE "variation_id" = $1`,
      [variation.id],
    )) as Array<{ count: number }>;
    expect(count).toBe(1);
  });

  it('rolls back the whole approval, contract value included, when a write fails', async () => {
    const variation = await submitted();
    const removeTrigger = await installPostgresFailureTrigger(dataSource, {
      table: 'activity_log',
      contractId: contract.id,
      marker: 'variation.approved',
      column: 'action',
    });
    try {
      const failed = await (
        await as(manager)
      ).post(`variations/${variation.id}/decision`, {
        decision: EVariationDecision.APPROVED,
        reason: 'Approved.',
      });
      expect(failed.status).toBe(500);
    } finally {
      await removeTrigger();
    }
    expect(await contractRow()).toMatchObject({
      current: '45000000000',
      revised: null,
    });
    const [row] = (await dataSource.query(
      `SELECT "status"::text AS status FROM "contract_variation" WHERE "id" = $1`,
      [variation.id],
    )) as Array<{ status: string }>;
    expect(row.status).toBe(EContractVariationStatus.SUBMITTED);
    const [{ count }] = (await dataSource.query(
      `SELECT COUNT(*)::int AS count FROM "contract_variation_approval" WHERE "variation_id" = $1`,
      [variation.id],
    )) as Array<{ count: number }>;
    expect(count).toBe(0);
  });

  it('keeps authority with the right people', async () => {
    const variation = await submitted({
      category: EContractVariationCategory.COST,
      amountDeltaMinor: '4500000000',
      timeAdjustmentDays: 0,
    });
    const decision = { decision: EVariationDecision.APPROVED, reason: 'Yes.' };
    // The contractor can't approve its own variation.
    expect(
      (
        await (
          await as(lead)
        ).post(`variations/${variation.id}/decision`, decision)
      ).status,
    ).toBe(403);
    // A Company Administrator can't take the Client Project Manager's step.
    expect(
      (
        await (
          await as(clientAdmin)
        ).post(`variations/${variation.id}/decision`, decision)
      ).status,
    ).toBe(403);
    await (
      await as(manager)
    ).post(`variations/${variation.id}/decision`, decision);
    // The contractor's administrator can't give the client's second approval.
    expect(
      (
        await (
          await as(contractorAdmin)
        ).post(`variation-approvals/${variation.id}/decision`, decision)
      ).status,
    ).toBe(403);
    // The Client Project Manager isn't a Company Administrator.
    expect(
      (
        await (
          await as(manager)
        ).post(`variation-approvals/${variation.id}/decision`, decision)
      ).status,
    ).toBe(403);
    // Another company sees nothing.
    expect(
      (await (await as(outsider)).get(`variation-approvals/${variation.id}`))
        .status,
    ).toBe(404);
  });

  it('keeps a draft with the contractor', async () => {
    const documentId = await supportingDocument(lead);
    const draft = await (
      await as(lead)
    ).post('variations', {
      title: 'Draft only',
      description: 'Not yet sent.',
      justification: 'Still being priced.',
      category: EContractVariationCategory.SCOPE,
      amountDeltaMinor: '0',
      timeAdjustmentDays: 0,
      evidence: [{ documentId }],
    });
    expect(draft.status).toBe(201);
    const pm = await as(manager);
    expect((await pm.get(`variations/${draft.body.id}`)).status).toBe(404);
    expect((await pm.get('variations')).body.data).toEqual([]);
  });

  it('refuses to change an approved variation in the database itself', async () => {
    const variation = await submitted();
    await (
      await as(manager)
    ).post(`variations/${variation.id}/decision`, {
      decision: EVariationDecision.APPROVED,
      reason: 'Approved.',
    });
    await expect(
      dataSource.query(
        `UPDATE "contract_variation" SET "amount_delta_minor" = 1 WHERE "id" = $1`,
        [variation.id],
      ),
    ).rejects.toThrow(/can't change/);
    await expect(
      dataSource.query(
        `UPDATE "contract_variation_history" SET "reason" = 'edited' WHERE "variation_id" = $1`,
        [variation.id],
      ),
    ).rejects.toThrow(/can't be changed/);
  });
});
