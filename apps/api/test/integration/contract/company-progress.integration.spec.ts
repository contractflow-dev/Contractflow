import {
  ECompanyRole,
  EMilestoneStatus,
  EPartyType,
  EStatus,
} from '@contractflow/contracts-schema';
import type { DataSource } from 'typeorm';
import { ContractPortfolioService } from '../../../src/modules/contract/services/contract-portfolio.service';
import { Contract } from '../../../src/modules/contract/entities/contract.entity';
import { ContractRepository } from '../../../src/modules/contract/repositories/contract.repository';
import { ContractStage } from '../../../src/modules/delivery/entities/contract-stage.entity';
import { Milestone } from '../../../src/modules/delivery/entities/milestone.entity';
import { TypeOrmCompanyProgressReader } from '../../../src/modules/delivery/repositories/company-progress.repository';
import { CompanyProgressService } from '../../../src/modules/delivery/services/company-progress.service';
import { CompanyUser } from '../../../src/modules/identity/entities/company-user.entity';
import type { Company } from '../../../src/modules/identity/entities/company.entity';
import { CompanyUserRepository } from '../../../src/modules/identity/repositories/company-user.respository';
import { CompanyScopeService } from '../../../src/modules/identity/services/company/company-scope.service';
import { ContractTestFactory } from '../../fixtures/contract-test.factory';
import { integrationEntities } from '../database/integration-entities';
import {
  destroyPostgresTestDatabase,
  initializePostgresTestDatabase,
} from '../database/postgres-test-database';

const DAY = 86_400_000;
const isoDate = (offsetDays: number) =>
  new Date(Date.now() + offsetDays * DAY).toISOString().slice(0, 10);

/** The dashboard's progress, read and summed against PostgreSQL. */
describe('Company contract progress (PostgreSQL)', () => {
  let dataSource: DataSource;
  let factory: ContractTestFactory;
  let service: CompanyProgressService;

  beforeAll(async () => {
    dataSource = await initializePostgresTestDatabase(integrationEntities);
    factory = new ContractTestFactory(dataSource);
    const companyScope = new CompanyScopeService(
      new CompanyUserRepository(dataSource.getRepository(CompanyUser)),
    );
    service = new CompanyProgressService(
      companyScope,
      new ContractPortfolioService(
        companyScope,
        new ContractRepository(dataSource.getRepository(Contract)),
      ),
      new TypeOrmCompanyProgressReader(dataSource.manager),
    );
  }, 60_000);

  afterEach(async () => {
    await factory.cleanup();
  });

  afterAll(async () => {
    await destroyPostgresTestDatabase();
  }, 60_000);

  async function contract(
    company: Company,
    title: string,
    options: {
      status?: string;
      archived?: boolean;
      endInDays?: number;
      revisedInDays?: number;
    } = {},
  ): Promise<Contract> {
    const created = await factory.createAdditionalContract(company);
    await factory.createAdditionalParty(created, company, EPartyType.AWARDING);
    await dataSource.query(
      `UPDATE contract SET title = $2, status = $3, start_date = $4,
         end_date = $5, revised_end_date = $6, deleted_at = $7 WHERE id = $1`,
      [
        created.id,
        title,
        options.status ?? 'active',
        isoDate(-50),
        isoDate(options.endInDays ?? 50),
        options.revisedInDays === undefined
          ? null
          : isoDate(options.revisedInDays),
        options.archived ? new Date() : null,
      ],
    );
    return created;
  }

  let sequence = 0;
  async function stage(
    contractId: string,
    weightBps: number,
    milestones: Array<[number, number, EMilestoneStatus?]> = [],
    changes: Partial<ContractStage> = {},
  ) {
    const stages = dataSource.getRepository(ContractStage);
    const saved = await stages.save(
      stages.create({
        contractId,
        name: 'Stage',
        description: null,
        sequence: (sequence += 1),
        status: EStatus.IN_PROGRESS,
        weightBps,
        plannedStartDate: isoDate(-50),
        plannedEndDate: isoDate(50),
        actualStartDate: null,
        actualEndDate: null,
        ...changes,
      }),
    );
    for (const [weight, approved, status] of milestones) {
      await insertMilestone(contractId, saved.id, weight, approved, status);
    }
    return saved;
  }

  async function insertMilestone(
    contractId: string,
    stageId: string,
    weightBps: number,
    approvedBps: number,
    status = EMilestoneStatus.IN_PROGRESS,
  ) {
    const milestones = dataSource.getRepository(Milestone);
    await milestones.save(
      milestones.create({
        contractId,
        contractStageId: stageId,
        title: 'Milestone',
        description: null,
        acceptanceCriteria: null,
        deliverables: null,
        sequence: (sequence += 1),
        weightBps,
        progressBps: 0,
        approvedBps,
        isPaymentMilestone: false,
        dueDate: isoDate(10),
        status,
      }),
    );
  }

  it('sums approved work by stage weight, against the stages’ planned dates', async () => {
    const { company } = await factory.createCompanyMember();
    const admin = await factory.createAdditionalMember(
      company,
      ECompanyRole.COMPANY_ADMIN,
    );
    const staged = await contract(company, 'Staged');
    // 25% of the contract, 40% approved: a cancelled milestone never counts.
    await stage(staged.id, 2500, [
      [4000, 10_000],
      [6000, 0],
      [6000, 10_000, EMilestoneStatus.CANCELLED],
    ]);
    // Its planned dates are later than today, so nothing is expected of it.
    await stage(staged.id, 7500, [], {
      plannedStartDate: isoDate(10),
      plannedEndDate: isoDate(50),
    });
    // Over by now, so expected in full; completed, so done in full.
    await stage(staged.id, 2500, [], {
      status: EStatus.COMPLETED,
      plannedEndDate: isoDate(-1),
    });
    await stage(staged.id, 2500, [], { status: EStatus.CANCELLED });
    const planned = await contract(company, 'No stages', {
      revisedInDays: 150,
    });

    const result = await service.getProgress(admin.userId, company.id);

    expect(result).toEqual({
      totalCount: 2,
      behindAfterBps: 1000,
      contracts: [
        {
          id: staged.id,
          referenceNumber: staged.referenceNumber,
          title: 'Staged',
          endDate: isoDate(50),
          stageCount: 3,
          completedStageCount: 1,
          // (2500 × 40% + 2500 × 100%) / 12,500
          progressBps: 2800,
          // (2500 × 50% + 2500 × 100%) / 12,500
          expectedBps: 3000,
          isBehind: false,
        },
        {
          id: planned.id,
          referenceNumber: planned.referenceNumber,
          title: 'No stages',
          // The revised end date.
          endDate: isoDate(150),
          stageCount: 0,
          completedStageCount: 0,
          progressBps: null,
          expectedBps: null,
          isBehind: false,
        },
      ],
    });
  });

  it('covers only the company’s own active, unarchived contracts', async () => {
    const { company: a } = await factory.createCompanyMember();
    const { company: b } = await factory.createCompanyMember();
    const [adminA, adminB, memberA] = [
      await factory.createAdditionalMember(a, ECompanyRole.COMPANY_ADMIN),
      await factory.createAdditionalMember(b, ECompanyRole.COMPANY_ADMIN),
      await factory.createAdditionalMember(a),
    ];
    const shared = await contract(a, 'Shared');
    await factory.createAdditionalParty(shared, b);
    await stage(shared.id, 10_000, [[10_000, 7000]]);
    await contract(a, 'Draft', { status: 'draft' });
    await contract(a, 'Archived', { archived: true });
    const own = await contract(a, 'Own');

    const forA = await service.getProgress(adminA.userId, a.id);
    expect(forA.contracts.map(({ id }) => id)).toEqual([shared.id, own.id]);
    // The other party sees the contract they share, and nothing else of A's.
    const forB = await service.getProgress(adminB.userId, b.id);
    expect(
      forB.contracts.map(({ id, progressBps }) => [id, progressBps]),
    ).toEqual([[shared.id, 7000]]);

    await expect(service.getProgress(memberA.userId, a.id)).rejects.toThrow(
      'Only company administrators',
    );
    await expect(service.getProgress(adminA.userId, b.id)).rejects.toThrow();
  });
});
