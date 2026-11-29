import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { FindOptionsWhere, Repository, SelectQueryBuilder } from 'typeorm';
import {
  EPaymentStatus,
  OPEN_PAYMENT_STATUSES,
  type PaymentListQuery,
} from '@contractflow/contracts-schema';
import { ContractScopedRepository } from '../../../common/database/repositories/contract-scoped.repository';
import type { IContractScope } from '../../../common/database/repositories/contract-scope.interface';
import { Invoice } from '../entities/invoice.entity';
import { Payment } from '../entities/payment.entity';

type Scope = IContractScope;

/**
 * Who sees which payments: the invoice's billed party sees all of them; its
 * issuing party sees them once approved; anyone else none.
 */
export interface IPaymentVisibility {
  viewerPartyId: string | null;
}

/** A payment with its invoice's number. */
export type PaymentWithInvoice = Payment & { invoiceNumber: string };

const OPEN = [...OPEN_PAYMENT_STATUSES] as string[];
const SEEN_BY_ISSUER = [EPaymentStatus.APPROVED, EPaymentStatus.RECEIVED];

@Injectable()
export class PaymentRepository extends ContractScopedRepository<Payment> {
  constructor(@InjectRepository(Payment) repository: Repository<Payment>) {
    super(repository);
  }

  findForUpdate(scope: Scope, paymentId: string) {
    return this.findOne(scope, {
      where: { id: paymentId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  append(scope: Scope, data: Partial<Payment>) {
    return this.save(scope, this.create(scope, data));
  }

  findByIdempotencyKey(scope: Scope, idempotencyKey: string) {
    return this.findOne(scope, {
      where: { idempotencyKey } as FindOptionsWhere<Payment>,
    });
  }

  /** Callers hold the contract's update lock. */
  async nextSequence(scope: Scope): Promise<number> {
    const query = await this.createScopedQueryBuilder(scope, 'payment');
    const row = await query
      .select('COALESCE(MAX(payment.sequence), 0)', 'max')
      .getRawOne<{ max: string | number }>();
    return Number(row?.max ?? 0) + 1;
  }

  /** What recorded, approved and received payments hold on an invoice. */
  async openTotalForInvoice(scope: Scope, invoiceId: string): Promise<bigint> {
    const query = await this.createScopedQueryBuilder(scope, 'payment');
    const row = await query
      .andWhere('payment.invoiceId = :invoiceId', { invoiceId })
      .andWhere('payment.status IN (:...open)', { open: OPEN })
      .select('COALESCE(SUM(payment.amount_minor), 0)::text', 'total')
      .getRawOne<{ total: string }>();
    return BigInt(row?.total ?? '0');
  }

  async findVisiblePage(
    scope: Scope,
    visibility: IPaymentVisibility,
    filters: PaymentListQuery,
    page: { skip: number; take: number },
  ): Promise<{ items: PaymentWithInvoice[]; total: number }> {
    const query = await this.visibleQuery(scope, visibility);
    if (filters.status)
      query.andWhere('payment.status = :status', { status: filters.status });
    if (filters.invoiceId)
      query.andWhere('payment.invoiceId = :invoiceId', {
        invoiceId: filters.invoiceId,
      });
    const total = await query.getCount();
    const { entities, raw } = await query
      .orderBy('payment.sequence', 'DESC')
      .offset(page.skip)
      .limit(page.take)
      .getRawAndEntities<{ payment_id: string; invoice_number: string }>();
    return { items: withNumbers(entities, raw), total };
  }

  async findVisible(
    scope: Scope,
    visibility: IPaymentVisibility,
    paymentId: string,
  ): Promise<PaymentWithInvoice | null> {
    const query = await this.visibleQuery(scope, visibility);
    const { entities, raw } = await query
      .andWhere('payment.id = :paymentId', { paymentId })
      .getRawAndEntities<{ payment_id: string; invoice_number: string }>();
    return withNumbers(entities, raw)[0] ?? null;
  }

  /** Counts by status of the payments the viewer sees. */
  async countByStatus(
    scope: Scope,
    visibility: IPaymentVisibility,
  ): Promise<Map<EPaymentStatus, number>> {
    const query = await this.visibleQuery(scope, visibility);
    const rows = await query
      .select('payment.status', 'status')
      .addSelect('COUNT(*)::int', 'count')
      .groupBy('payment.status')
      .getRawMany<{ status: EPaymentStatus; count: number }>();
    return new Map(rows.map(({ status, count }) => [status, Number(count)]));
  }

  private async visibleQuery(
    scope: Scope,
    visibility: IPaymentVisibility,
  ): Promise<SelectQueryBuilder<Payment>> {
    const query = await this.createScopedQueryBuilder(scope, 'payment');
    query
      .innerJoin(Invoice, 'invoice', 'invoice.id = payment.invoiceId')
      .addSelect('invoice.invoice_number', 'invoice_number');
    if (!visibility.viewerPartyId) return query.andWhere('1 = 0');
    return query.andWhere(
      '(invoice.billedToPartyId = :viewer OR (invoice.issuedByPartyId = :viewer AND payment.status IN (:...seen)))',
      { viewer: visibility.viewerPartyId, seen: SEEN_BY_ISSUER },
    );
  }
}

function withNumbers(
  entities: Payment[],
  raw: Array<{ payment_id: string; invoice_number: string }>,
): PaymentWithInvoice[] {
  const numbers = new Map(
    raw.map((row) => [row.payment_id, row.invoice_number]),
  );
  return entities.map((payment) =>
    Object.assign(payment, { invoiceNumber: numbers.get(payment.id) ?? '' }),
  );
}
