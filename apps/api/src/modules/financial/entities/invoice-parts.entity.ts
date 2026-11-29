import { Column, Entity, JoinColumn, ManyToOne } from 'typeorm';
import {
  ECurrencyCode,
  EInvoiceAdjustmentType,
} from '@contractflow/contracts-schema';
import { Contract } from '../../contract/entities/contract.entity';
import { BaseCustomEntity } from '../../cross-cutting/entities/base-custom.entity';
import { DocumentVersion } from '../../cross-cutting/entities/document-version.entity';
import { Document } from '../../cross-cutting/entities/document.entity';
import { Milestone } from '../../delivery/entities/milestone.entity';
import { Invoice } from './invoice.entity';

/**
 * The parts of an invoice. They change only while it is a draft (trigger
 * invoice_parts_fixed) and follow it on delete.
 */
abstract class InvoicePart extends BaseCustomEntity {
  @Column({ name: 'contract_id', type: 'varchar', length: 26 })
  contractId!: string;
  @ManyToOne(() => Contract, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contract_id', referencedColumnName: 'id' })
  contract!: Contract;

  @Column({ name: 'invoice_id', type: 'varchar', length: 26 })
  invoiceId!: string;
  @ManyToOne(() => Invoice, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'invoice_id', referencedColumnName: 'id' })
  invoice!: Invoice;
}

/** One line: an approved payment milestone, or part of it. */
@Entity('invoice_line_item')
export class InvoiceLineItem extends InvoicePart {
  @Column({ name: 'milestone_id', type: 'varchar', length: 26 })
  milestoneId!: string;
  @ManyToOne(() => Milestone, { onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'milestone_id', referencedColumnName: 'id' })
  milestone!: Milestone;

  @Column({ name: 'line_number', type: 'int' })
  lineNumber!: number;

  @Column({ name: 'description', type: 'varchar', length: 500 })
  description!: string;

  /** A milestone line bills one unit at its amount. */
  @Column({ name: 'quantity_milli', type: 'bigint' })
  quantityMilli!: string;

  @Column({ name: 'unit_of_measure', type: 'varchar', length: 20 })
  unitOfMeasure!: string;

  @Column({ name: 'unit_price_minor', type: 'bigint' })
  unitPriceMinor!: string;

  @Column({ name: 'amount_minor', type: 'bigint' })
  amountMinor!: string;

  @Column({ name: 'currency_code', type: 'char', length: 3 })
  currencyCode!: ECurrencyCode;
}

/** A deduction or addition the API calculated. */
@Entity('invoice_adjustment')
export class InvoiceAdjustment extends InvoicePart {
  @Column({
    name: 'adjustment_type',
    type: 'enum',
    enum: EInvoiceAdjustmentType,
  })
  adjustmentType!: EInvoiceAdjustmentType;

  @Column({ name: 'description', type: 'varchar', length: 255 })
  description!: string;

  @Column({ name: 'rate_bps', type: 'int' })
  rateBps!: number;

  @Column({ name: 'base_amount_minor', type: 'bigint' })
  baseAmountMinor!: string;

  /** Negative for a deduction. */
  @Column({ name: 'amount_minor', type: 'bigint' })
  amountMinor!: string;

  @Column({ name: 'currency_code', type: 'char', length: 3 })
  currencyCode!: ECurrencyCode;
}

@Entity('invoice_attachment')
export class InvoiceAttachment extends InvoicePart {
  @Column({ name: 'document_id', type: 'varchar', length: 26 })
  documentId!: string;
  @ManyToOne(() => Document, { onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'document_id', referencedColumnName: 'id' })
  document!: Document;

  @Column({ name: 'document_version_id', type: 'varchar', length: 26 })
  documentVersionId!: string;
  @ManyToOne(() => DocumentVersion, { onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'document_version_id', referencedColumnName: 'id' })
  documentVersion!: DocumentVersion;

  @Column({ name: 'caption', type: 'varchar', length: 500, nullable: true })
  caption!: string | null;

  @Column({ name: 'position', type: 'int' })
  position!: number;
}
