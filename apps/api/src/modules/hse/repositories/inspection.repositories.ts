import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { FindOptionsWhere, Repository } from 'typeorm';
import {
  EHseInspectionStatus,
  type HseInspectionListQuery,
} from '@contractflow/contracts-schema';
import { ContractScopedRepository } from '../../../common/database/repositories/contract-scoped.repository';
import type { IContractScope } from '../../../common/database/repositories/contract-scope.interface';
import { HseInspectionFinding } from '../entities/hse-inspection-finding.entity';
import { HseInspection } from '../entities/hse-inspection.entity';

type Scope = IContractScope;
type Page = { skip: number; take: number };

const escapeLike = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Inspections. Every query is limited to the scoped contract. */
@Injectable()
export class HseInspectionRepository extends ContractScopedRepository<HseInspection> {
  constructor(
    @InjectRepository(HseInspection) repository: Repository<HseInspection>,
  ) {
    super(repository);
  }

  findForUpdate(scope: Scope, inspectionId: string) {
    return this.findOne(scope, {
      where: { id: inspectionId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  append(scope: Scope, data: Partial<HseInspection>) {
    return this.save(scope, this.create(scope, data));
  }

  /** Callers hold the contract's update lock. */
  async nextSequence(scope: Scope): Promise<number> {
    const query = await this.createScopedQueryBuilder(scope, 'inspection');
    const row = await query
      .select('COALESCE(MAX(inspection.sequence), 0)', 'max')
      .getRawOne<{ max: string | number }>();
    return Number(row?.max ?? 0) + 1;
  }

  /** The party's own inspections and the other side's completed ones. */
  async findVisiblePage(
    scope: Scope,
    partyId: string,
    filters: HseInspectionListQuery,
    page: Page,
  ): Promise<{ items: HseInspection[]; total: number }> {
    const query = await this.createScopedQueryBuilder(scope, 'inspection');
    query.andWhere(
      '(inspection.contractPartyId = :partyId OR inspection.status = :completed)',
      { partyId, completed: EHseInspectionStatus.COMPLETED },
    );
    if (filters.status)
      query.andWhere('inspection.status = :status', {
        status: filters.status,
      });
    if (filters.inspectionType)
      query.andWhere('inspection.inspectionType = :type', {
        type: filters.inspectionType,
      });
    if (filters.overallResult)
      query.andWhere('inspection.overallResult = :result', {
        result: filters.overallResult,
      });
    if (filters.contractSiteId)
      query.andWhere('inspection.contractSiteId = :site', {
        site: filters.contractSiteId,
      });
    const search = filters.search?.trim();
    if (search)
      query.andWhere('inspection.referenceNumber ILIKE :search', {
        search: `%${escapeLike(search)}%`,
      });
    const [items, total] = await query
      .orderBy('inspection.scheduledDate', 'DESC')
      .addOrderBy('inspection.sequence', 'DESC')
      .skip(page.skip)
      .take(page.take)
      .getManyAndCount();
    return { items, total };
  }

  findInContract(scope: Scope, inspectionId: string) {
    return this.findOne(scope, { where: { id: inspectionId } });
  }

  /** The party's own inspections and the other side's completed ones. */
  async listVisible(scope: Scope, partyId: string) {
    const query = await this.createScopedQueryBuilder(scope, 'inspection');
    return query
      .andWhere(
        '(inspection.contractPartyId = :partyId OR inspection.status = :completed)',
        { partyId, completed: EHseInspectionStatus.COMPLETED },
      )
      .getMany();
  }
}

/** An inspection's findings. */
@Injectable()
export class HseInspectionFindingRepository extends ContractScopedRepository<HseInspectionFinding> {
  constructor(
    @InjectRepository(HseInspectionFinding)
    repository: Repository<HseInspectionFinding>,
  ) {
    super(repository);
  }

  listForInspection(scope: Scope, inspectionId: string) {
    return this.findAll(scope, {
      where: {
        hseInspectionId: inspectionId,
      } as FindOptionsWhere<HseInspectionFinding>,
      order: { itemNumber: 'ASC' },
    });
  }

  listForInspections(scope: Scope, inspectionIds: string[]) {
    if (!inspectionIds.length) return Promise.resolve([]);
    return this.scopedQuery(scope)
      .andWhere('e.hseInspectionId IN (:...inspectionIds)', { inspectionIds })
      .getMany();
  }

  findForUpdate(scope: Scope, findingId: string) {
    return this.findOne(scope, {
      where: { id: findingId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  findManyInContract(scope: Scope, findingIds: string[]) {
    if (!findingIds.length) return Promise.resolve([]);
    return this.scopedQuery(scope)
      .andWhere('e.id IN (:...findingIds)', { findingIds })
      .getMany();
  }

  append(scope: Scope, data: Partial<HseInspectionFinding>) {
    return this.save(scope, this.create(scope, data));
  }

  /** Callers hold the inspection's lock. */
  async nextItemNumber(scope: Scope, inspectionId: string): Promise<number> {
    const query = await this.createScopedQueryBuilder(scope, 'finding');
    const row = await query
      .select('COALESCE(MAX(finding.itemNumber), 0)', 'max')
      .andWhere('finding.hseInspectionId = :inspectionId', { inspectionId })
      .getRawOne<{ max: string | number }>();
    return Number(row?.max ?? 0) + 1;
  }
}
