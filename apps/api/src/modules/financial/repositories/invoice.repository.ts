import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  In,
  Not,
  type FindOptionsWhere,
  type Repository,
  type SelectQueryBuilder,
} from 'typeorm';
import {
  BILLED_INVOICE_STATUSES,
  EInvoiceAdjustmentType,
  EInvoiceStatus,
  type InvoiceListQuery,
} from '@contractflow/contracts-schema';
import { ContractScopedRepository } from '../../../common/database/repositories/contract-scoped.repository';
import type { IContractScope } from '../../../common/database/repositories/contract-scope.interface';
import {
  InvoiceAdjustment,
  InvoiceLineItem,
} from '../entities/invoice-parts.entity';
import { Invoice } from '../entities/invoice.entity';

type Scope = IContractScope;

/** Drafts are visible to the issuing party only; null hides every draft. */
export interface IInvoiceVisibility {
  viewerPartyId: string | null;
}

const BILLED = [...BILLED_INVOICE_STATUSES] as string[];

/**
 * Invoices. Every query is limited to the scoped contract, and the scope's
 * company must be a party to it.
 */
@Injectable()
export class InvoiceRepository extends ContractScopedRepository<Invoice> {
  constructor(@InjectRepository(Invoice) repository: Repository<Invoice>) {
    super(repository);
  }

  findForUpdate(scope: Scope, invoiceId: string) {
    return this.findOne(scope, {
      where: { id: invoiceId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  append(scope: Scope, data: Partial<Invoice>) {
    return this.save(scope, this.create(scope, data));
  }

  /** Callers hold the contract's update lock. */
  async nextSequence(scope: Scope): Promise<number> {
    const query = await this.createScopedQueryBuilder(scope, 'invoice');
    const row = await query
      .select('COALESCE(MAX(invoice.sequence), 0)', 'max')
      .getRawOne<{ max: string | number }>();
    return Number(row?.max ?? 0) + 1;
  }

  findResubmission(scope: Scope, invoiceId: string) {
    return this.findOne(scope, {
      where: { resubmitsInvoiceId: invoiceId } as FindOptionsWhere<Invoice>,
    });
  }

  /** Billed gross on other invoices. */
  async billedGross(scope: Scope, excludeInvoiceId?: string): Promise<bigint> {
    const query = await this.createScopedQueryBuilder(scope, 'invoice');
    query.andWhere('invoice.status IN (:...billed)', { billed: BILLED });
    if (excludeInvoiceId)
      query.andWhere('invoice.id <> :exclude', { exclude: excludeInvoiceId });
    const row = await query
      .select('COALESCE(SUM(invoice.gross_amount_minor), 0)::text', 'total')
      .getRawOne<{ total: string }>();
    return BigInt(row?.total ?? '0');
  }

  /** Advance recovered on other billed invoices, as a positive amount. */
  async advanceRecovered(
    scope: Scope,
    excludeInvoiceId?: string,
  ): Promise<bigint> {
    const query = this.repository.manager
      .getRepository(InvoiceAdjustment)
      .createQueryBuilder('adjustment')
      .innerJoin(Invoice, 'invoice', 'invoice.id = adjustment.invoiceId')
      .where('adjustment.contractId = :contractId', {
        contractId: scope.contractId,
      })
      .andWhere('adjustment.adjustmentType = :type', {
        type: EInvoiceAdjustmentType.ADVANCE_PAYMENT,
      })
      .andWhere('invoice.status IN (:...billed)', { billed: BILLED });
    if (excludeInvoiceId)
      query.andWhere('invoice.id <> :exclude', { exclude: excludeInvoiceId });
    const row = await query
      .select('COALESCE(-SUM(adjustment.amount_minor), 0)::text', 'total')
      .getRawOne<{ total: string }>();
    return BigInt(row?.total ?? '0');
  }

  /** Amount billed per milestone on other billed invoices. */
  async invoicedByMilestone(
    scope: Scope,
    milestoneIds: string[],
    excludeInvoiceId?: string,
  ): Promise<Map<string, bigint>> {
    const result = new Map<string, bigint>();
    if (!milestoneIds.length) return result;
    const query = this.repository.manager
      .getRepository(InvoiceLineItem)
      .createQueryBuilder('line')
      .innerJoin(Invoice, 'invoice', 'invoice.id = line.invoiceId')
      .where('line.contractId = :contractId', { contractId: scope.contractId })
      .andWhere('line.milestoneId IN (:...milestoneIds)', { milestoneIds })
      .andWhere('invoice.status IN (:...billed)', { billed: BILLED });
    if (excludeInvoiceId)
      query.andWhere('invoice.id <> :exclude', { exclude: excludeInvoiceId });
    const rows = await query
      .select('line.milestoneId', 'milestoneId')
      .addSelect('SUM(line.amount_minor)::text', 'total')
      .groupBy('line.milestoneId')
      .getRawMany<{ milestoneId: string; total: string }>();
    for (const row of rows) result.set(row.milestoneId, BigInt(row.total));
    return result;
  }

  async findVisiblePage(
    scope: Scope,
    visibility: IInvoiceVisibility,
    filters: InvoiceListQuery,
    page: { skip: number; take: number },
  ): Promise<{ items: Invoice[]; total: number }> {
    const query = await this.createScopedQueryBuilder(scope, 'invoice');
    applyVisibility(query, visibility);
    if (filters.status)
      query.andWhere('invoice.status = :status', { status: filters.status });
    const search = filters.search?.trim();
    if (search) {
      query.andWhere('invoice.invoiceNumber ILIKE :search', {
        search: `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`,
      });
    }
    const [items, total] = await query
      .orderBy('invoice.sequence', 'DESC')
      .skip(page.skip)
      .take(page.take)
      .getManyAndCount();
    return { items, total };
  }

  async findVisible(
    scope: Scope,
    visibility: IInvoiceVisibility,
    invoiceId: string,
  ) {
    const query = await this.createScopedQueryBuilder(scope, 'invoice');
    applyVisibility(query, visibility);
    return query.andWhere('invoice.id = :invoiceId', { invoiceId }).getOne();
  }

  /** Every non-draft invoice, for the financial summary. */
  listSubmitted(scope: Scope) {
    return this.findAll(scope, {
      where: {
        status: Not(In([EInvoiceStatus.DRAFT])),
      } as FindOptionsWhere<Invoice>,
    });
  }
}

function applyVisibility(
  query: SelectQueryBuilder<Invoice>,
  visibility: IInvoiceVisibility,
) {
  if (visibility.viewerPartyId) {
    query.andWhere(
      '(invoice.status <> :draft OR invoice.issuedByPartyId = :viewerPartyId)',
      {
        draft: EInvoiceStatus.DRAFT,
        viewerPartyId: visibility.viewerPartyId,
      },
    );
  } else {
    query.andWhere('invoice.status <> :draft', { draft: EInvoiceStatus.DRAFT });
  }
}
