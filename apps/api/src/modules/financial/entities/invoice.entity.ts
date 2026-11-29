import { Entity, Column, ManyToOne, JoinColumn } from 'typeorm';
import {
  ECurrencyCode,
  EInvoiceStatus,
  EInvoiceType,
} from '@contractflow/contracts-schema';
import { Contract } from '../../contract/entities/contract.entity';
import { ContractParty } from '../../contract/entities/contract-party.entity';
import { BaseCustomEntity } from '../../cross-cutting/entities/base-custom.entity';
import { CompanyUser } from '../../identity/entities/company-user.entity';

/**
 * An invoice from the contractor (issuing party) to the client (billed
 * party). Its content is fixed once submitted (trigger invoice_fixed); only
 * its status, the client's decision and the amount paid change after that.
 */
@Entity('invoice')
export class Invoice extends BaseCustomEntity {
  @Column({ name: 'contract_id', type: 'varchar', length: 26 })
  contractId!: string;
  @ManyToOne(() => Contract, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contract_id', referencedColumnName: 'id' })
  contract!: Contract;

  @Column({ name: 'issued_by_party_id', type: 'varchar', length: 26 })
  issuedByPartyId!: string;
  @ManyToOne(() => ContractParty, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'issued_by_party_id', referencedColumnName: 'id' })
  issuedByContractParty!: ContractParty;

  @Column({ name: 'billed_to_party_id', type: 'varchar', length: 26 })
  billedToPartyId!: string;
  @ManyToOne(() => ContractParty, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'billed_to_party_id', referencedColumnName: 'id' })
  billedToContractParty!: ContractParty;

  @Column({ name: 'sequence', type: 'int' })
  sequence!: number;

  @Column({ name: 'invoice_number', type: 'varchar', length: 40 })
  invoiceNumber!: string;

  @Column({ name: 'invoice_type', type: 'enum', enum: EInvoiceType })
  invoiceType!: EInvoiceType;

  @Column({
    name: 'status',
    type: 'enum',
    enum: EInvoiceStatus,
    enumName: 'invoice_status_enum',
  })
  status!: EInvoiceStatus;

  @Column({ name: 'issue_date', type: 'date', nullable: true })
  issueDate!: string | null;

  @Column({ name: 'due_date', type: 'date', nullable: true })
  dueDate!: string | null;

  @Column({ name: 'period_start', type: 'date' })
  periodStart!: string;

  @Column({ name: 'period_end', type: 'date' })
  periodEnd!: string;

  @Column({ name: 'currency_code', type: 'char', length: 3 })
  currencyCode!: ECurrencyCode;

  @Column({ name: 'gross_amount_minor', type: 'bigint' })
  grossAmountMinor!: string;

  @Column({ name: 'adjustments_total_minor', type: 'bigint' })
  adjustmentsTotalMinor!: string;

  @Column({ name: 'net_payable_minor', type: 'bigint' })
  netPayableMinor!: string;

  @Column({ name: 'amount_paid_minor', type: 'bigint' })
  amountPaidMinor!: string;

  @Column({ name: 'vat_rate_bps', type: 'int' })
  vatRateBps!: number;

  @Column({ name: 'withholding_tax_rate_bps', type: 'int' })
  withholdingTaxRateBps!: number;

  @Column({
    name: 'resubmits_invoice_id',
    type: 'varchar',
    length: 26,
    nullable: true,
  })
  resubmitsInvoiceId!: string | null;

  @Column({ name: 'created_by_id', type: 'varchar', length: 26 })
  createdById!: string;

  @Column({ name: 'submitted_at', type: 'timestamptz', nullable: true })
  submittedAt!: Date | null;

  @Column({
    name: 'submitted_by_id',
    type: 'varchar',
    length: 26,
    nullable: true,
  })
  submittedById!: string | null;
  @ManyToOne(() => CompanyUser, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'submitted_by_id', referencedColumnName: 'id' })
  submittedBy!: CompanyUser | null;

  @Column({ name: 'certified_at', type: 'timestamptz', nullable: true })
  certifiedAt!: Date | null;

  @Column({
    name: 'certified_by_id',
    type: 'varchar',
    length: 26,
    nullable: true,
  })
  certifiedById!: string | null;
  @ManyToOne(() => CompanyUser, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'certified_by_id', referencedColumnName: 'id' })
  certifiedBy!: CompanyUser | null;

  @Column({ name: 'certification_note', type: 'text', nullable: true })
  certificationNote!: string | null;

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
}
