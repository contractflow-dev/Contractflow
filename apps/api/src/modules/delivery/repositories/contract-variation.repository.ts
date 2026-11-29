import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  In,
  type FindOptionsWhere,
  type Repository,
  type SelectQueryBuilder,
} from 'typeorm';
import {
  EContractVariationStatus,
  OPEN_VARIATION_STATUSES,
  type ContractVariationListQuery,
} from '@contractflow/contracts-schema';
import { ContractScopedRepository } from '../../../common/database/repositories/contract-scoped.repository';
import type { IContractScope } from '../../../common/database/repositories/contract-scope.interface';
import { ContractVariation } from '../entities/contract-variation.entity';

type Scope = IContractScope;

/** What a reader may see of the contract's variations. */
export interface IVariationVisibility {
  /**
   * The reader's own party: drafts are listed only for the party that
   * raised them. Null hides every draft.
   */
  viewerPartyId: string | null;
  /** Only variations that need the second approval (Company Administrator). */
  secondApprovalOnly?: boolean;
}

/**
 * Contract variations. Every query is limited to the scoped contract, and
 * the scope's company must be a party to it.
 */
@Injectable()
export class ContractVariationRepository extends ContractScopedRepository<ContractVariation> {
  constructor(
    @InjectRepository(ContractVariation)
    repository: Repository<ContractVariation>,
  ) {
    super(repository);
  }

  findForUpdate(scope: Scope, variationId: string) {
    return this.findOne(scope, {
      where: { id: variationId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  /**
   * The next sequence on the contract. Callers hold the contract's update
   * lock, so two variations can't take the same one.
   */
  async nextSequence(scope: Scope): Promise<number> {
    const query = await this.createScopedQueryBuilder(scope, 'variation');
    const row = await query
      .select('COALESCE(MAX(variation.sequence), 0)', 'max')
      .getRawOne<{ max: string | number }>();
    return Number(row?.max ?? 0) + 1;
  }

  append(scope: Scope, data: Partial<ContractVariation>) {
    return this.save(scope, this.create(scope, data));
  }

  /** Every approved variation, oldest decision first. */
  listApproved(scope: Scope) {
    return this.findAll(scope, {
      where: {
        status: EContractVariationStatus.APPROVED,
      } as FindOptionsWhere<ContractVariation>,
      order: { decidedAt: 'ASC', id: 'ASC' },
    });
  }

  /** Every submitted variation that isn't final yet. */
  listOpen(scope: Scope) {
    return this.findAll(scope, {
      where: {
        status: In([...OPEN_VARIATION_STATUSES]),
      } as FindOptionsWhere<ContractVariation>,
      order: { sequence: 'ASC' },
    });
  }

  /** One page, filtered and sorted, of what the reader may see. */
  async findVisiblePage(
    scope: Scope,
    visibility: IVariationVisibility,
    filters: ContractVariationListQuery,
    page: { skip: number; take: number },
  ): Promise<{ items: ContractVariation[]; total: number }> {
    const query = await this.createScopedQueryBuilder(scope, 'variation');
    applyVisibility(query, visibility);
    if (filters.status) {
      query.andWhere('variation.status = :status', { status: filters.status });
    }
    if (filters.category) {
      query.andWhere('variation.category = :category', {
        category: filters.category,
      });
    }
    const search = filters.search?.trim();
    if (search) {
      query.andWhere(
        '(variation.referenceNumber ILIKE :search OR variation.title ILIKE :search)',
        { search: `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%` },
      );
    }
    switch (filters.sort) {
      case 'oldest':
        query.orderBy('variation.sequence', 'ASC');
        break;
      case 'reference':
        query.orderBy('variation.referenceNumber', 'ASC');
        break;
      case 'amount':
        query
          .orderBy('ABS(variation.amount_delta_minor)', 'DESC')
          .addOrderBy('variation.sequence', 'DESC');
        break;
      default:
        query.orderBy('variation.sequence', 'DESC');
    }
    const [items, total] = await query
      .skip(page.skip)
      .take(page.take)
      .getManyAndCount();
    return { items, total };
  }

  /** One variation the reader may see, or null. */
  async findVisible(
    scope: Scope,
    visibility: IVariationVisibility,
    variationId: string,
  ): Promise<ContractVariation | null> {
    const query = await this.createScopedQueryBuilder(scope, 'variation');
    applyVisibility(query, visibility);
    return query
      .andWhere('variation.id = :variationId', { variationId })
      .getOne();
  }

  /** The approved variation, on this contract, that a new one may amend. */
  findApproved(scope: Scope, variationId: string) {
    return this.findOne(scope, {
      where: {
        id: variationId,
        status: EContractVariationStatus.APPROVED,
      } as FindOptionsWhere<ContractVariation>,
    });
  }

  findByIdsInContract(scope: Scope, ids: string[]) {
    if (!ids.length) return Promise.resolve([]);
    return this.findAll(scope, { where: { id: In(ids) } });
  }
}

function applyVisibility(
  query: SelectQueryBuilder<ContractVariation>,
  visibility: IVariationVisibility,
): void {
  if (visibility.viewerPartyId) {
    query.andWhere(
      '(variation.status <> :draft OR variation.raisedByPartyId = :viewerPartyId)',
      {
        draft: EContractVariationStatus.DRAFT,
        viewerPartyId: visibility.viewerPartyId,
      },
    );
  } else {
    query.andWhere('variation.status <> :draft', {
      draft: EContractVariationStatus.DRAFT,
    });
  }
  if (visibility.secondApprovalOnly) {
    query.andWhere('variation.requiresSecondApproval = true');
  }
}
