import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  In,
  type FindOptionsWhere,
  type Repository,
  type SelectQueryBuilder,
} from 'typeorm';
import {
  ESiteDailyLogStatus,
  type SiteDailyLogListQuery,
} from '@contractflow/contracts-schema';
import { ContractScopedRepository } from '../../../common/database/repositories/contract-scoped.repository';
import type { IContractScope } from '../../../common/database/repositories/contract-scope.interface';
import { SiteDailyLog } from '../entities/site-daily-log.entity';

type Scope = IContractScope;

/**
 * Drafts are visible to the party that wrote them only; null hides every
 * draft (the client).
 */
export interface IDailyLogVisibility {
  viewerPartyId: string | null;
}

/**
 * Daily site logs. Every query is limited to the scoped contract, and the
 * scope's company must be a party to it.
 */
@Injectable()
export class SiteDailyLogRepository extends ContractScopedRepository<SiteDailyLog> {
  constructor(
    @InjectRepository(SiteDailyLog) repository: Repository<SiteDailyLog>,
  ) {
    super(repository);
  }

  findForUpdate(scope: Scope, logId: string) {
    return this.findOne(scope, {
      where: { id: logId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  append(scope: Scope, data: Partial<SiteDailyLog>) {
    return this.save(scope, this.create(scope, data));
  }

  /** The site's logs for a day that aren't superseded (at most a version and its correction). */
  findCurrentForDay(scope: Scope, contractSiteId: string, logDate: string) {
    return this.findAll(scope, {
      where: {
        contractSiteId,
        logDate,
        status: In([ESiteDailyLogStatus.DRAFT, ESiteDailyLogStatus.SUBMITTED]),
      } as FindOptionsWhere<SiteDailyLog>,
    });
  }

  findOpenCorrection(scope: Scope, logId: string) {
    return this.findOne(scope, {
      where: {
        supersedesLogId: logId,
        status: ESiteDailyLogStatus.DRAFT,
      } as FindOptionsWhere<SiteDailyLog>,
    });
  }

  /** The site's latest submitted log before a day, for copying lines forward. */
  async findPreviousSubmitted(
    scope: Scope,
    contractSiteId: string,
    beforeDay: string,
  ): Promise<SiteDailyLog | null> {
    const query = await this.createScopedQueryBuilder(scope, 'log');
    return query
      .andWhere('log.contractSiteId = :contractSiteId', { contractSiteId })
      .andWhere('log.logDate < :beforeDay', { beforeDay })
      .andWhere('log.status = :submitted', {
        submitted: ESiteDailyLogStatus.SUBMITTED,
      })
      .orderBy('log.logDate', 'DESC')
      .getOne();
  }

  async findVisiblePage(
    scope: Scope,
    visibility: IDailyLogVisibility,
    filters: SiteDailyLogListQuery,
    page: { skip: number; take: number },
  ): Promise<{ items: SiteDailyLog[]; total: number }> {
    const query = await this.createScopedQueryBuilder(scope, 'log');
    applyVisibility(query, visibility);
    if (!filters.includeSuperseded) {
      query.andWhere('log.status <> :superseded', {
        superseded: ESiteDailyLogStatus.SUPERSEDED,
      });
    }
    if (filters.contractSiteId) {
      query.andWhere('log.contractSiteId = :siteId', {
        siteId: filters.contractSiteId,
      });
    }
    if (filters.status) {
      query.andWhere('log.status = :status', { status: filters.status });
    }
    if (filters.fromDay) {
      query.andWhere('log.logDate >= :fromDay', { fromDay: filters.fromDay });
    }
    if (filters.toDay) {
      query.andWhere('log.logDate <= :toDay', { toDay: filters.toDay });
    }
    const [items, total] = await query
      .orderBy('log.logDate', 'DESC')
      .addOrderBy('log.contractSiteId', 'ASC')
      .addOrderBy('log.version', 'DESC')
      .skip(page.skip)
      .take(page.take)
      .getManyAndCount();
    return { items, total };
  }

  async findVisible(
    scope: Scope,
    visibility: IDailyLogVisibility,
    logId: string,
  ): Promise<SiteDailyLog | null> {
    const query = await this.createScopedQueryBuilder(scope, 'log');
    applyVisibility(query, visibility);
    return query.andWhere('log.id = :logId', { logId }).getOne();
  }

  /** Logs in a range that aren't superseded, for the calendar. */
  async findForRange(
    scope: Scope,
    visibility: IDailyLogVisibility,
    fromDay: string,
    toDay: string,
  ): Promise<SiteDailyLog[]> {
    const query = await this.createScopedQueryBuilder(scope, 'log');
    applyVisibility(query, visibility);
    return query
      .andWhere('log.logDate BETWEEN :fromDay AND :toDay', { fromDay, toDay })
      .andWhere('log.status <> :superseded', {
        superseded: ESiteDailyLogStatus.SUPERSEDED,
      })
      .getMany();
  }

  /** Every version of a site's day that the reader may see, oldest first. */
  async findVersions(
    scope: Scope,
    visibility: IDailyLogVisibility,
    contractSiteId: string,
    logDate: string,
  ): Promise<SiteDailyLog[]> {
    const query = await this.createScopedQueryBuilder(scope, 'log');
    applyVisibility(query, visibility);
    return query
      .andWhere('log.contractSiteId = :contractSiteId', { contractSiteId })
      .andWhere('log.logDate = :logDate', { logDate })
      .orderBy('log.version', 'ASC')
      .getMany();
  }
}

function applyVisibility(
  query: SelectQueryBuilder<SiteDailyLog>,
  visibility: IDailyLogVisibility,
): void {
  if (visibility.viewerPartyId) {
    query.andWhere(
      '(log.status <> :draft OR log.contractPartyId = :viewerPartyId)',
      {
        draft: ESiteDailyLogStatus.DRAFT,
        viewerPartyId: visibility.viewerPartyId,
      },
    );
  } else {
    query.andWhere('log.status <> :draft', {
      draft: ESiteDailyLogStatus.DRAFT,
    });
  }
}
