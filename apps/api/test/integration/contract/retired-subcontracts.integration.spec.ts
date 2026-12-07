import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  EClientContractRole,
  ECompanyRole,
  EContractStatus,
  EContractType,
  EContractorContractRole,
  ECurrencyCode,
  EPartyType,
  type ContractRole,
} from '@contractflow/contracts-schema';
import type { DataSource } from 'typeorm';
import { TypeOrmUnitOfWork } from '../../../src/common/database/typeorm-unit-of-work';
import { ContractPartyInvitation } from '../../../src/modules/contract/entities/contract-party-invitation.entity';
import { ContractParty } from '../../../src/modules/contract/entities/contract-party.entity';
import { ContractRoleAssignment } from '../../../src/modules/contract/entities/contract-role-assignment.entity';
import { ContractStatusHistory } from '../../../src/modules/contract/entities/contract-status-history.entity';
import { ContractWorkspaceEntity } from '../../../src/modules/contract/entities/contract-workspace.entity';
import { Contract } from '../../../src/modules/contract/entities/contract.entity';
import { ContractLifecycleContextFactory } from '../../../src/modules/contract/repositories/contract-lifecycle-context.factory';
import { ContractPartyRepository } from '../../../src/modules/contract/repositories/contract-party.repository';
import { ContractRoleAssignmentRepository } from '../../../src/modules/contract/repositories/contract-role-assignment.repository';
import { ContractStatusHistoryRepository } from '../../../src/modules/contract/repositories/contract-status-history.repository';
import { ContractWorkspaceRepository } from '../../../src/modules/contract/repositories/contract-workspace.repository';
import { ContractRepository } from '../../../src/modules/contract/repositories/contract.repository';
import { ContractAccessService } from '../../../src/modules/contract/services/contract-access.service';
import { ContractLifecycleService } from '../../../src/modules/contract/services/contract-lifecycle.service';
import { ContractService } from '../../../src/modules/contract/services/contract.service';
import type { CompanyUser } from '../../../src/modules/identity/entities/company-user.entity';
import { CompanyUser as CompanyUserEntity } from '../../../src/modules/identity/entities/company-user.entity';
import type { Company } from '../../../src/modules/identity/entities/company.entity';
import { CompanyUserRepository } from '../../../src/modules/identity/repositories/company-user.respository';
import { CompanyScopeService } from '../../../src/modules/identity/services/company/company-scope.service';
import type { MailService } from '../../../src/modules/mail/mail.service';
import { ContractTestFactory } from '../../fixtures/contract-test.factory';
import { integrationEntities } from '../database/integration-entities';
import {
  destroyPostgresTestDatabase,
  initializePostgresTestDatabase,
} from '../database/postgres-test-database';

/**
 * Subcontracts are retired (stage 2 of contract groups): no new ones, and a
 * former subcontract is managed and shown like any contract. Its link to
 * the main contract stays in the database until stage 3, and its group
 * comes from migration SubcontractsToGroups1795000000000.
 */
describe('Retired subcontracts (PostgreSQL)', () => {
  let dataSource: DataSource | undefined;
  let factory: ContractTestFactory | undefined;
  let lifecycle: ContractLifecycleService;
  let contracts: ContractService;

  let client: Company;
  let clientAdmin: CompanyUser;
  let contractor: Company;
  let contractorAdmin: CompanyUser;
  let contractorLead: CompanyUser;
  let subcontractor: Company;
  let main: Contract;
  let former: Contract;
  let contractorParty: ContractParty;
  const created = new Set<string>();

  beforeAll(async () => {
    dataSource = await initializePostgresTestDatabase(integrationEntities);
    factory = new ContractTestFactory(dataSource);
    lifecycle = new ContractLifecycleService(
      new TypeOrmUnitOfWork(dataSource, new ContractLifecycleContextFactory()),
      {
        sendContractPartyInvitationEmail: async () => undefined,
      } as unknown as MailService,
    );
    const companyUsers = new CompanyUserRepository(
      dataSource.getRepository(CompanyUserEntity),
    );
    const parties = new ContractPartyRepository(
      dataSource.getRepository(ContractParty),
    );
    const roleAssignments = new ContractRoleAssignmentRepository(
      dataSource.getRepository(ContractRoleAssignment),
    );
    const contractRepository = new ContractRepository(
      dataSource.getRepository(Contract),
    );
    const workspaces = new ContractWorkspaceRepository(
      dataSource.getRepository(ContractWorkspaceEntity),
      dataSource.getRepository(ContractParty),
    );
    contracts = new ContractService(
      new CompanyScopeService(companyUsers),
      parties,
      new ContractStatusHistoryRepository(
        dataSource.getRepository(ContractStatusHistory),
      ),
      contractRepository,
      companyUsers,
      workspaces,
      roleAssignments,
      new ContractAccessService(
        companyUsers,
        parties,
        roleAssignments,
        contractRepository,
        workspaces,
      ),
    );
  }, 60_000);

  const assign = (
    party: ContractParty,
    member: CompanyUser,
    role: ContractRole,
  ) =>
    dataSource!.getRepository(ContractRoleAssignment).save(
      dataSource!.getRepository(ContractRoleAssignment).create({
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

  beforeEach(async () => {
    ({ company: client, member: clientAdmin } =
      await factory!.createCompanyMember(ECompanyRole.COMPANY_ADMIN));
    ({ company: contractor, member: contractorAdmin } =
      await factory!.createCompanyMember(ECompanyRole.COMPANY_ADMIN));
    contractorLead = await factory!.createAdditionalMember(contractor);
    ({ company: subcontractor } = await factory!.createCompanyMember(
      ECompanyRole.COMPANY_ADMIN,
    ));

    main = await factory!.createAdditionalContract(client);
    await dataSource!
      .getRepository(Contract)
      .update({ id: main.id }, { status: EContractStatus.ACTIVE });
    const clientParty = await factory!.createAdditionalParty(
      main,
      client,
      EPartyType.AWARDING,
    );
    await assign(
      clientParty,
      clientAdmin,
      EClientContractRole.CLIENT_PROJECT_MANAGER,
    );
    contractorParty = await factory!.createAdditionalParty(
      main,
      contractor,
      EPartyType.AWARDED,
    );
    await assign(
      contractorParty,
      contractorLead,
      EContractorContractRole.CONTRACTOR_PROJECT_LEAD,
    );

    // Created as a subcontract before they were retired: the contractor
    // awards it to a subcontractor.
    former = await factory!.createAdditionalContract(contractor, {
      parentContractId: main.id,
    });
    const formerParty = await factory!.createAdditionalParty(
      former,
      contractor,
      EPartyType.AWARDING,
    );
    await assign(
      formerParty,
      contractorLead,
      EClientContractRole.CLIENT_PROJECT_MANAGER,
    );
  });

  afterEach(async () => {
    // Subcontracts the service created go before their main contract.
    for (const id of created) {
      await dataSource!.getRepository(Contract).delete({ id });
    }
    created.clear();
    await factory?.cleanup();
  });

  afterAll(async () => {
    try {
      await factory?.cleanup();
    } finally {
      await destroyPostgresTestDatabase();
    }
  }, 60_000);

  const request = (overrides: Record<string, unknown> = {}) =>
    ({
      referenceNumber: `RET-${Date.now()}`,
      title: 'Piling works',
      contractType: EContractType.SERVICE,
      partyType: EPartyType.AWARDING,
      workspaces: ['project'],
      originalValueMinor: '1000',
      currencyCode: ECurrencyCode.NGN,
      retentionRateBps: 500,
      paymentTermsDays: 30,
      awardDate: '2026-01-01',
      startDate: '2026-01-02',
      endDate: '2026-12-31',
      defectsLiabilityDays: 365,
      timezone: 'Africa/Lagos',
      ...overrides,
    }) as never;

  it('refuses a new subcontract, creating nothing', async () => {
    const before = await dataSource!.getRepository(Contract).count();
    for (const member of [contractorLead, contractorAdmin]) {
      await expect(
        lifecycle.create(
          member.userId,
          member.companyId,
          request({ parentContractId: main.id }),
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(await dataSource!.getRepository(Contract).count()).toBe(before);
  });

  it('still creates a contract when an older web app sends no parent', async () => {
    const createdContract = await lifecycle.create(
      contractorAdmin.userId,
      contractor.id,
      request({ parentContractId: null }),
    );
    created.add(createdContract.id);
    expect(createdContract.parentContractId).toBeNull();
  });

  it('shows no parent or subcontracts, on either contract', async () => {
    const mainDetail = await contracts.get(
      clientAdmin.userId,
      client.id,
      main.id,
    );
    expect(mainDetail.subcontracts).toEqual([]);
    const formerDetail = await contracts.get(
      contractorLead.userId,
      contractor.id,
      former.id,
    );
    expect(formerDetail.contract.parentContractId).toBeNull();
    expect(formerDetail.parentContract).toBeNull();
    const list = await contracts.list(contractorLead.userId, contractor.id, {
      page: 1,
      limit: 50,
    });
    for (const row of list.data) {
      expect(row).toMatchObject({
        parentContractId: null,
        parentContract: null,
      });
    }
  });

  it('manages a former subcontract like any contract: its creator’s administrator invites', async () => {
    // The Project Lead on the main contract no longer decides.
    await expect(
      lifecycle.inviteCompany(contractorLead.userId, contractor.id, former.id, {
        email: subcontractor.email,
        partyType: EPartyType.AWARDED,
      } as never),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      lifecycle.inviteCompany(
        contractorAdmin.userId,
        contractor.id,
        former.id,
        {
          email: subcontractor.email,
          partyType: EPartyType.AWARDED,
        } as never,
      ),
    ).resolves.toMatchObject({ partyType: EPartyType.AWARDED });
    await dataSource!
      .getRepository(ContractPartyInvitation)
      .delete({ targetCompanyId: subcontractor.id });
  });

  it('lets the main contract’s client join a former subcontract', async () => {
    await expect(
      factory!.createAdditionalParty(former, client, EPartyType.AWARDED),
    ).resolves.toMatchObject({ companyId: client.id });
  });
});
