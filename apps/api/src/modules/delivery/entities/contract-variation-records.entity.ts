import { Column, Entity, JoinColumn, ManyToOne } from 'typeorm';
import type {
  EVariationApprovalStep,
  EVariationDecision,
} from '@contractflow/contracts-schema';
import { Contract } from '../../contract/entities/contract.entity';
import { BaseCustomEntity } from '../../cross-cutting/entities/base-custom.entity';
import { Document } from '../../cross-cutting/entities/document.entity';
import { DocumentVersion } from '../../cross-cutting/entities/document-version.entity';
import { CompanyUser } from '../../identity/entities/company-user.entity';
import { ContractStage } from './contract-stage.entity';
import { ContractVariation } from './contract-variation.entity';
import { Milestone } from './milestone.entity';

/** A stage or a milestone a variation names (exactly one of the two). */
@Entity('contract_variation_impact')
export class ContractVariationImpact extends BaseCustomEntity {
  @Column({ name: 'contract_id', type: 'varchar', length: 26 })
  contractId!: string;
  @ManyToOne(() => Contract, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contract_id', referencedColumnName: 'id' })
  contract!: Contract;

  @Column({ name: 'variation_id', type: 'varchar', length: 26 })
  variationId!: string;
  @ManyToOne(() => ContractVariation, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'variation_id', referencedColumnName: 'id' })
  variation!: ContractVariation;

  @Column({
    name: 'contract_stage_id',
    type: 'varchar',
    length: 26,
    nullable: true,
  })
  contractStageId!: string | null;
  @ManyToOne(() => ContractStage, { onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'contract_stage_id', referencedColumnName: 'id' })
  contractStage!: ContractStage | null;

  @Column({ name: 'milestone_id', type: 'varchar', length: 26, nullable: true })
  milestoneId!: string | null;
  @ManyToOne(() => Milestone, { onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'milestone_id', referencedColumnName: 'id' })
  milestone!: Milestone | null;
}

/** A supporting document of a variation, at the version attached. */
@Entity('contract_variation_evidence')
export class ContractVariationEvidence extends BaseCustomEntity {
  @Column({ name: 'contract_id', type: 'varchar', length: 26 })
  contractId!: string;
  @ManyToOne(() => Contract, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contract_id', referencedColumnName: 'id' })
  contract!: Contract;

  @Column({ name: 'variation_id', type: 'varchar', length: 26 })
  variationId!: string;
  @ManyToOne(() => ContractVariation, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'variation_id', referencedColumnName: 'id' })
  variation!: ContractVariation;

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

/**
 * One client decision step on a variation: the Client Project Manager's
 * (initial) or the client Company Administrator's (second). Written once;
 * the database refuses updates.
 */
@Entity('contract_variation_approval')
export class ContractVariationApproval extends BaseCustomEntity {
  @Column({ name: 'contract_id', type: 'varchar', length: 26 })
  contractId!: string;
  @ManyToOne(() => Contract, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contract_id', referencedColumnName: 'id' })
  contract!: Contract;

  @Column({ name: 'variation_id', type: 'varchar', length: 26 })
  variationId!: string;
  @ManyToOne(() => ContractVariation, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'variation_id', referencedColumnName: 'id' })
  variation!: ContractVariation;

  @Column({ name: 'step', type: 'varchar', length: 20 })
  step!: EVariationApprovalStep;

  @Column({ name: 'decision', type: 'varchar', length: 20 })
  decision!: EVariationDecision;

  @Column({ name: 'decided_by_id', type: 'varchar', length: 26 })
  decidedById!: string;
  @ManyToOne(() => CompanyUser, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'decided_by_id', referencedColumnName: 'id' })
  decidedBy!: CompanyUser;

  @Column({ name: 'decided_by_company_id', type: 'varchar', length: 26 })
  decidedByCompanyId!: string;

  @Column({ name: 'reason', type: 'text' })
  reason!: string;

  @Column({ name: 'decided_at', type: 'timestamptz' })
  decidedAt!: Date;
}

/**
 * One event in a variation's life, with who acted, as what role, for which
 * company, why, and the values before and after. Written in the same
 * transaction as the change; the database refuses updates.
 */
@Entity('contract_variation_history')
export class ContractVariationHistory extends BaseCustomEntity {
  @Column({ name: 'contract_id', type: 'varchar', length: 26 })
  contractId!: string;
  @ManyToOne(() => Contract, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contract_id', referencedColumnName: 'id' })
  contract!: Contract;

  @Column({ name: 'variation_id', type: 'varchar', length: 26 })
  variationId!: string;
  @ManyToOne(() => ContractVariation, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'variation_id', referencedColumnName: 'id' })
  variation!: ContractVariation;

  @Column({ name: 'action', type: 'varchar', length: 40 })
  action!: string;

  @Column({ name: 'from_status', type: 'varchar', length: 40, nullable: true })
  fromStatus!: string | null;

  @Column({ name: 'to_status', type: 'varchar', length: 40, nullable: true })
  toStatus!: string | null;

  @Column({ name: 'actor_company_user_id', type: 'varchar', length: 26 })
  actorCompanyUserId!: string;
  @ManyToOne(() => CompanyUser, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'actor_company_user_id', referencedColumnName: 'id' })
  actorCompanyUser!: CompanyUser;

  @Column({ name: 'actor_company_id', type: 'varchar', length: 26 })
  actorCompanyId!: string;

  @Column({ name: 'actor_role', type: 'varchar', length: 60 })
  actorRole!: string;

  @Column({ name: 'reason', type: 'text', nullable: true })
  reason!: string | null;

  @Column({ name: 'before', type: 'jsonb', nullable: true })
  before!: Record<string, unknown> | null;

  @Column({ name: 'after', type: 'jsonb', nullable: true })
  after!: Record<string, unknown> | null;

  @Column({ name: 'metadata', type: 'jsonb', default: () => "'{}'::jsonb" })
  metadata!: Record<string, unknown>;

  @Column({ name: 'occurred_at', type: 'timestamptz' })
  occurredAt!: Date;
}
