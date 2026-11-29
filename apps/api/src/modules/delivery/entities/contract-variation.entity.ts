import { Entity, Column, ManyToOne, JoinColumn } from 'typeorm';
import {
  EContractVariationCategory,
  EContractVariationStatus,
  EContractVariationType,
  ECurrencyCode,
} from '@contractflow/contracts-schema';
import { Contract } from '../../contract/entities/contract.entity';
import { CompanyUser } from '../../identity/entities/company-user.entity';
import { ContractParty } from '../../contract/entities/contract-party.entity';
import { BaseCustomEntity } from '../../cross-cutting/entities/base-custom.entity';
import type { IVariationThresholdSnapshot } from '../services/variation-workflow.rules';

/**
 * A proposed change to a contract, raised by the Contractor Project Lead and
 * decided by the client (Variation Decision Register D-01 to D-10). Its
 * amount and days apply to the contract only once it is approved. The
 * database refuses any change once it is approved, rejected or withdrawn
 * (trigger contract_variation_final).
 */
@Entity('contract_variation')
export class ContractVariation extends BaseCustomEntity {
  @Column({ name: 'contract_id', type: 'varchar', length: 26 })
  contractId!: string;
  @ManyToOne(() => Contract, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contract_id', referencedColumnName: 'id' })
  contract!: Contract;

  /** The awarded party that raised it. */
  @Column({ name: 'raised_by_party_id', type: 'varchar', length: 26 })
  raisedByPartyId!: string;
  @ManyToOne(() => ContractParty, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'raised_by_party_id', referencedColumnName: 'id' })
  raisedByParty!: ContractParty;

  @Column({ name: 'sequence', type: 'int' })
  sequence!: number;

  @Column({ name: 'reference_number', type: 'varchar', length: 40 })
  referenceNumber!: string;

  @Column({ name: 'title', type: 'varchar', length: 255 })
  title!: string;

  @Column({ name: 'description', type: 'text' })
  description!: string;

  @Column({ name: 'justification', type: 'text' })
  justification!: string;

  @Column({
    name: 'category',
    type: 'enum',
    enum: EContractVariationCategory,
    enumName: 'contract_variation_category_enum',
  })
  category!: EContractVariationCategory;

  /** The original variation type; no longer set. */
  @Column({
    name: 'variation_type',
    type: 'enum',
    enum: EContractVariationType,
    nullable: true,
  })
  variationType!: EContractVariationType | null;

  @Column({
    name: 'status',
    type: 'enum',
    enum: EContractVariationStatus,
    enumName: 'contract_variation_status_enum',
  })
  status!: EContractVariationStatus;

  /** Signed: negative reduces the contract value. */
  @Column({ name: 'amount_delta_minor', type: 'bigint' })
  amountDeltaMinor!: string;

  @Column({ name: 'currency_code', type: 'char', length: 3 })
  currencyCode!: ECurrencyCode;

  /** Signed calendar days: negative brings the end date forward. */
  @Column({ name: 'time_adjustment_days', type: 'int' })
  timeAdjustmentDays!: number;

  @Column({ name: 'scope_impact', type: 'text', nullable: true })
  scopeImpact!: string | null;

  @Column({ name: 'schedule_impact', type: 'text', nullable: true })
  scheduleImpact!: string | null;

  @Column({ name: 'original_value_minor', type: 'bigint' })
  originalValueMinor!: string;

  @Column({ name: 'original_end_date', type: 'date' })
  originalEndDate!: string;

  @Column({
    name: 'supersedes_variation_id',
    type: 'varchar',
    length: 26,
    nullable: true,
  })
  supersedesVariationId!: string | null;

  @Column({ name: 'requires_second_approval', type: 'boolean', nullable: true })
  requiresSecondApproval!: boolean | null;

  @Column({ name: 'threshold_snapshot', type: 'jsonb', nullable: true })
  thresholdSnapshot!: IVariationThresholdSnapshot | null;

  @Column({ name: 'created_by_id', type: 'varchar', length: 26 })
  createdById!: string;
  @ManyToOne(() => CompanyUser, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'created_by_id', referencedColumnName: 'id' })
  createdBy!: CompanyUser;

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

  /** When it reached its final status (approved, rejected or withdrawn). */
  @Column({ name: 'decided_at', type: 'timestamptz', nullable: true })
  decidedAt!: Date | null;

  @Column({
    name: 'decided_by_id',
    type: 'varchar',
    length: 26,
    nullable: true,
  })
  decidedById!: string | null;
  @ManyToOne(() => CompanyUser, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'decided_by_id', referencedColumnName: 'id' })
  decidedBy!: CompanyUser | null;

  @Column({ name: 'decision_reason', type: 'text', nullable: true })
  decisionReason!: string | null;
}
