import { Column, Entity, JoinColumn, ManyToOne } from 'typeorm';
import {
  EHseInspectionStatus,
  EHseInspectionType,
  EHseOverallResult,
} from '@contractflow/contracts-schema';
import { Contract } from '../../contract/entities/contract.entity';
import { ContractParty } from '../../contract/entities/contract-party.entity';
import { BaseCustomEntity } from '../../cross-cutting/entities/base-custom.entity';
import { CompanyUser } from '../../identity/entities/company-user.entity';
import { ContractSite } from '../../site-operations/entities/contract-site.entity';

/**
 * An HSE inspection of one of the contract's sites, run by one side's HSE
 * roles: scheduled, started, its findings recorded, then completed with an
 * overall result or cancelled. Completed and cancelled inspections can't
 * change (trigger hse_inspection_decided).
 */
@Entity('hse_inspection')
export class HseInspection extends BaseCustomEntity {
  @Column({ name: 'contract_id', type: 'varchar', length: 26 })
  contractId!: string;
  @ManyToOne(() => Contract, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contract_id', referencedColumnName: 'id' })
  contract!: Contract;

  @Column({ name: 'contract_site_id', type: 'varchar', length: 26 })
  contractSiteId!: string;
  @ManyToOne(() => ContractSite, { onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'contract_site_id', referencedColumnName: 'id' })
  contractSite!: ContractSite;

  /** The side that runs the inspection. */
  @Column({ name: 'contract_party_id', type: 'varchar', length: 26 })
  contractPartyId!: string;
  @ManyToOne(() => ContractParty, { onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'contract_party_id', referencedColumnName: 'id' })
  contractParty!: ContractParty;

  /** The accountable member, also when an outside inspector did it. */
  @Column({ name: 'inspector_company_user_id', type: 'varchar', length: 26 })
  inspectorCompanyUserId!: string;
  @ManyToOne(() => CompanyUser, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'inspector_company_user_id',
    referencedColumnName: 'id',
  })
  inspector!: CompanyUser;

  @Column({ name: 'sequence', type: 'int' })
  sequence!: number;

  @Column({ name: 'reference_number', type: 'varchar', length: 40 })
  referenceNumber!: string;

  @Column({ name: 'inspection_type', type: 'enum', enum: EHseInspectionType })
  inspectionType!: EHseInspectionType;

  @Column({ name: 'status', type: 'enum', enum: EHseInspectionStatus })
  status!: EHseInspectionStatus;

  @Column({ name: 'scheduled_date', type: 'date' })
  scheduledDate!: string;

  @Column({ name: 'started_at', type: 'timestamptz', nullable: true })
  startedAt!: Date | null;

  @Column({ name: 'conducted_at', type: 'timestamptz', nullable: true })
  conductedAt!: Date | null;

  @Column({
    name: 'external_inspector_first_name',
    type: 'varchar',
    length: 100,
    nullable: true,
  })
  externalInspectorFirstName!: string | null;

  @Column({
    name: 'external_inspector_last_name',
    type: 'varchar',
    length: 100,
    nullable: true,
  })
  externalInspectorLastName!: string | null;

  @Column({
    name: 'external_inspector_organization',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  externalInspectorOrganization!: string | null;

  @Column({
    name: 'overall_result',
    type: 'enum',
    enum: EHseOverallResult,
    nullable: true,
  })
  overallResult!: EHseOverallResult | null;

  @Column({ name: 'score_bps', type: 'int', nullable: true })
  scoreBps!: number | null;

  @Column({ name: 'summary', type: 'text', nullable: true })
  summary!: string | null;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt!: Date | null;

  @Column({
    name: 'completed_by_id',
    type: 'varchar',
    length: 26,
    nullable: true,
  })
  completedById!: string | null;
  @ManyToOne(() => CompanyUser, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'completed_by_id', referencedColumnName: 'id' })
  completedBy!: CompanyUser | null;

  @Column({ name: 'cancelled_at', type: 'timestamptz', nullable: true })
  cancelledAt!: Date | null;

  @Column({
    name: 'cancelled_by_id',
    type: 'varchar',
    length: 26,
    nullable: true,
  })
  cancelledById!: string | null;
  @ManyToOne(() => CompanyUser, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'cancelled_by_id', referencedColumnName: 'id' })
  cancelledBy!: CompanyUser | null;

  @Column({ name: 'cancellation_reason', type: 'text', nullable: true })
  cancellationReason!: string | null;
}
