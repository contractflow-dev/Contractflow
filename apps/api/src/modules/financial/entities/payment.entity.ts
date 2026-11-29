import { Column, Entity, JoinColumn, ManyToOne } from 'typeorm';
import {
  ECurrencyCode,
  EPaymentMethod,
  EPaymentStatus,
} from '@contractflow/contracts-schema';
import { Contract } from '../../contract/entities/contract.entity';
import { BaseCustomEntity } from '../../cross-cutting/entities/base-custom.entity';
import { CompanyUser } from '../../identity/entities/company-user.entity';
import { Invoice } from './invoice.entity';

/**
 * A payment against a certified invoice, in the invoice's currency. Recorded
 * by the client's finance role, approved or rejected by a Finance Director
 * other than the recorder, and received when the contractor confirms it.
 * Only the workflow's steps can change it (trigger payment_steps). The FX
 * columns stay empty: payments are in the invoice currency.
 */
@Entity('payment')
export class Payment extends BaseCustomEntity {
  @Column({ name: 'contract_id', type: 'varchar', length: 26 })
  contractId!: string;
  @ManyToOne(() => Contract, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contract_id', referencedColumnName: 'id' })
  contract!: Contract;

  @Column({ name: 'invoice_id', type: 'varchar', length: 26 })
  invoiceId!: string;
  @ManyToOne(() => Invoice, { onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'invoice_id', referencedColumnName: 'id' })
  invoice!: Invoice;

  @Column({ name: 'sequence', type: 'int' })
  sequence!: number;

  @Column({ name: 'payment_reference', type: 'varchar', length: 40 })
  paymentReference!: string;

  @Column({ name: 'idempotency_key', type: 'varchar', length: 64 })
  idempotencyKey!: string;

  @Column({ name: 'amount_minor', type: 'bigint' })
  amountMinor!: string;

  @Column({ name: 'currency_code', type: 'char', length: 3 })
  currencyCode!: ECurrencyCode;

  @Column({ name: 'invoice_amount_minor', type: 'bigint' })
  invoiceAmountMinor!: string;

  @Column({ name: 'invoice_currency_code', type: 'char', length: 3 })
  invoiceCurrencyCode!: ECurrencyCode;

  @Column({
    name: 'fx_base_currency_code',
    type: 'char',
    length: 3,
    nullable: true,
  })
  fxBaseCurrencyCode!: string | null;

  @Column({ name: 'fx_rate_micro', type: 'bigint', nullable: true })
  fxRateMicro!: string | null;

  @Column({
    name: 'fx_rate_source',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  fxRateSource!: string | null;

  @Column({ name: 'fx_rate_at', type: 'timestamptz', nullable: true })
  fxRateAt!: Date | null;

  @Column({ name: 'payment_method', type: 'enum', enum: EPaymentMethod })
  paymentMethod!: EPaymentMethod;

  @Column({
    name: 'status',
    type: 'enum',
    enum: EPaymentStatus,
    enumName: 'payment_status_enum',
  })
  status!: EPaymentStatus;

  @Column({ name: 'payment_date', type: 'date' })
  paymentDate!: string;

  @Column({
    name: 'external_reference',
    type: 'varchar',
    length: 100,
    nullable: true,
  })
  externalReference!: string | null;

  @Column({ name: 'notes', type: 'text', nullable: true })
  notes!: string | null;

  @Column({ name: 'recorded_at', type: 'timestamptz' })
  recordedAt!: Date;

  @Column({ name: 'recorded_by_id', type: 'varchar', length: 26 })
  recordedById!: string;
  @ManyToOne(() => CompanyUser, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'recorded_by_id', referencedColumnName: 'id' })
  recordedBy!: CompanyUser;

  @Column({ name: 'approved_at', type: 'timestamptz', nullable: true })
  approvedAt!: Date | null;

  @Column({
    name: 'approved_by_id',
    type: 'varchar',
    length: 26,
    nullable: true,
  })
  approvedById!: string | null;

  @Column({ name: 'rejected_at', type: 'timestamptz', nullable: true })
  rejectedAt!: Date | null;

  @Column({
    name: 'rejected_by_id',
    type: 'varchar',
    length: 26,
    nullable: true,
  })
  rejectedById!: string | null;

  @Column({ name: 'rejection_reason', type: 'text', nullable: true })
  rejectionReason!: string | null;

  @Column({ name: 'cancelled_at', type: 'timestamptz', nullable: true })
  cancelledAt!: Date | null;

  @Column({
    name: 'cancelled_by_id',
    type: 'varchar',
    length: 26,
    nullable: true,
  })
  cancelledById!: string | null;

  @Column({ name: 'receipt_confirmed_at', type: 'timestamptz', nullable: true })
  receiptConfirmedAt!: Date | null;

  @Column({
    name: 'receipt_confirmed_by_id',
    type: 'varchar',
    length: 26,
    nullable: true,
  })
  receiptConfirmedById!: string | null;
}
