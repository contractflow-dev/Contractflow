import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { FindOptionsWhere, Repository } from 'typeorm';
import {
  EHseActionStatus,
  EHseInspectionStatus,
  type HseCorrectiveActionListQuery,
  type HseIncidentListQuery,
} from '@contractflow/contracts-schema';
import { ContractScopedRepository } from '../../../common/database/repositories/contract-scoped.repository';
import type { IContractScope } from '../../../common/database/repositories/contract-scope.interface';
import { HseCorrectiveAction } from '../entities/hse-corrective-action.entity';
import { HseIncidentPerson } from '../entities/hse-incident-person.entity';
import { HseIncident } from '../entities/hse-incident.entity';
import { HseInspectionFinding } from '../entities/hse-inspection-finding.entity';
import { HseInspection } from '../entities/hse-inspection.entity';

type Scope = IContractScope;
type Page = { skip: number; take: number };

const escapeLike = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Incidents. Every query is limited to the scoped contract. */
@Injectable()
export class HseIncidentRepository extends ContractScopedRepository<HseIncident> {
  constructor(
    @InjectRepository(HseIncident) repository: Repository<HseIncident>,
  ) {
    super(repository);
  }

  findForUpdate(scope: Scope, incidentId: string) {
    return this.findOne(scope, {
      where: { id: incidentId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  append(scope: Scope, data: Partial<HseIncident>) {
    return this.save(scope, this.create(scope, data));
  }

  /** Callers hold the contract's update lock. */
  async nextSequence(scope: Scope): Promise<number> {
    const query = await this.createScopedQueryBuilder(scope, 'incident');
    const row = await query
      .select('COALESCE(MAX(incident.sequence), 0)', 'max')
      .getRawOne<{ max: string | number }>();
    return Number(row?.max ?? 0) + 1;
  }

  async findFilteredPage(
    scope: Scope,
    filters: HseIncidentListQuery,
    page: Page,
  ): Promise<{ items: HseIncident[]; total: number }> {
    const query = await this.createScopedQueryBuilder(scope, 'incident');
    if (filters.status)
      query.andWhere('incident.status = :status', { status: filters.status });
    if (filters.severity)
      query.andWhere('incident.severity = :severity', {
        severity: filters.severity,
      });
    if (filters.contractSiteId)
      query.andWhere('incident.contractSiteId = :site', {
        site: filters.contractSiteId,
      });
    const search = filters.search?.trim();
    if (search)
      query.andWhere('incident.referenceNumber ILIKE :search', {
        search: `%${escapeLike(search)}%`,
      });
    const [items, total] = await query
      .orderBy('incident.occurredAt', 'DESC')
      .addOrderBy('incident.sequence', 'DESC')
      .skip(page.skip)
      .take(page.take)
      .getManyAndCount();
    return { items, total };
  }

  findInContract(scope: Scope, incidentId: string) {
    return this.findOne(scope, { where: { id: incidentId } });
  }

  listAll(scope: Scope) {
    return this.findAll(scope, {});
  }
}

/** The people involved in incidents. */
@Injectable()
export class HseIncidentPersonRepository extends ContractScopedRepository<HseIncidentPerson> {
  constructor(
    @InjectRepository(HseIncidentPerson)
    repository: Repository<HseIncidentPerson>,
  ) {
    super(repository);
  }

  listForIncident(scope: Scope, incidentId: string) {
    return this.findAll(scope, {
      where: {
        hseIncidentId: incidentId,
      } as FindOptionsWhere<HseIncidentPerson>,
      order: { position: 'ASC' },
    });
  }

  /** Replaces the incident's list. Callers hold the incident's lock. */
  async replace(
    scope: Scope,
    incidentId: string,
    rows: Array<Partial<HseIncidentPerson>>,
  ): Promise<void> {
    await this.deleteMany(scope, {
      hseIncidentId: incidentId,
    } as FindOptionsWhere<HseIncidentPerson>);
    if (!rows.length) return;
    await this.saveMany(
      scope,
      rows.map((row, index) =>
        this.create(scope, {
          ...row,
          hseIncidentId: incidentId,
          position: index + 1,
        }),
      ),
    );
  }
}

/** Corrective actions. */
@Injectable()
export class HseCorrectiveActionRepository extends ContractScopedRepository<HseCorrectiveAction> {
  constructor(
    @InjectRepository(HseCorrectiveAction)
    repository: Repository<HseCorrectiveAction>,
  ) {
    super(repository);
  }

  findForUpdate(scope: Scope, actionId: string) {
    return this.findOne(scope, {
      where: { id: actionId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  append(scope: Scope, data: Partial<HseCorrectiveAction>) {
    return this.save(scope, this.create(scope, data));
  }

  listForIncident(scope: Scope, incidentId: string) {
    return this.findAll(scope, {
      where: {
        hseIncidentId: incidentId,
      } as FindOptionsWhere<HseCorrectiveAction>,
      order: { createdAt: 'ASC' },
    });
  }

  listForIncidents(scope: Scope, incidentIds: string[]) {
    if (!incidentIds.length) return Promise.resolve([]);
    return this.scopedQuery(scope)
      .andWhere('e.hseIncidentId IN (:...incidentIds)', { incidentIds })
      .getMany();
  }

  listForFindings(scope: Scope, findingIds: string[]) {
    if (!findingIds.length) return Promise.resolve([]);
    return this.scopedQuery(scope)
      .andWhere('e.hseInspectionFindingId IN (:...findingIds)', { findingIds })
      .orderBy('e.createdAt', 'ASC')
      .getMany();
  }

  /**
   * Incident actions, and the actions of the inspections the party can read:
   * its own, and the other side's completed ones.
   */
  private async visibleQuery(scope: Scope, partyId: string) {
    const query = await this.createScopedQueryBuilder(scope, 'action');
    return query
      .leftJoin(
        HseInspectionFinding,
        'finding',
        'finding.id = action.hseInspectionFindingId',
      )
      .leftJoin(
        HseInspection,
        'inspection',
        'inspection.id = finding.hseInspectionId',
      )
      .andWhere(
        '(action.hseInspectionFindingId IS NULL OR inspection.contractPartyId = :partyId OR inspection.status = :completed)',
        { partyId, completed: EHseInspectionStatus.COMPLETED },
      );
  }

  async findFilteredPage(
    scope: Scope,
    filters: HseCorrectiveActionListQuery & { today: string; partyId: string },
    page: Page,
  ): Promise<{ items: HseCorrectiveAction[]; total: number }> {
    const query = await this.visibleQuery(scope, filters.partyId);
    if (filters.status)
      query.andWhere('action.status = :status', { status: filters.status });
    if (filters.overdue)
      query
        .andWhere('action.status = :open', { open: EHseActionStatus.OPEN })
        .andWhere('action.dueDate < :today', { today: filters.today });
    const [items, total] = await query
      .orderBy('action.dueDate', 'ASC')
      .addOrderBy('action.createdAt', 'ASC')
      .skip(page.skip)
      .take(page.take)
      .getManyAndCount();
    return { items, total };
  }

  findInContract(scope: Scope, actionId: string) {
    return this.findOne(scope, { where: { id: actionId } });
  }

  async listVisible(scope: Scope, partyId: string) {
    return (await this.visibleQuery(scope, partyId)).getMany();
  }
}
