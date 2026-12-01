import { Column, Entity, JoinColumn, ManyToOne } from 'typeorm';
import {
  ECurrencyCode,
  EHseIncidentStatus,
  EHseIncidentType,
  EHseSeverity,
} from '@contractflow/contracts-schema';
import { Contract } from '../../contract/entities/contract.entity';
import { ContractParty } from '../../contract/entities/contract-party.entity';
import { BaseCustomEntity } from '../../cross-cutting/entities/base-custom.entity';
import { CompanyUser } from '../../identity/entities/company-user.entity';
import { ContractSite } from '../../site-operations/entities/contract-site.entity';

/**
 * An HSE incident on one of the contract's sites: reported by HSE or site
 * staff, investigated by the contractor's HSE role, closed by the client's
 * HSE Manager. A closed incident can't change (trigger hse_incident_closed).
 */
@Entity('hse_incident')
export class HseIncident extends BaseCustomEntity {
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

  @Column({ name: 'sequence', type: 'int' })
  sequence!: number;

  @Column({ name: 'reference_number', type: 'varchar', length: 40 })
  referenceNumber!: string;

  @Column({ name: 'incident_type', type: 'enum', enum: EHseIncidentType })
  incidentType!: EHseIncidentType;

  @Column({ name: 'severity', type: 'enum', enum: EHseSeverity })
  severity!: EHseSeverity;

  @Column({
    name: 'status',
    type: 'enum',
    enum: EHseIncidentStatus,
    enumName: 'hse_incident_status_enum',
  })
  status!: EHseIncidentStatus;

  @Column({ name: 'occurred_at', type: 'timestamptz' })
  occurredAt!: Date;

  @Column({ name: 'location_detail', type: 'varchar', length: 255 })
  locationDetail!: string;

  @Column({ name: 'description', type: 'text' })
  description!: string;

  @Column({ name: 'immediate_action_taken', type: 'text' })
  immediateActionTaken!: string;

  @Column({ name: 'root_cause', type: 'text', nullable: true })
  rootCause!: string | null;

  @Column({ name: 'investigation_summary', type: 'text', nullable: true })
  investigationSummary!: string | null;

  @Column({ name: 'lost_time_days', type: 'int', default: 0 })
  lostTimeDays!: number;

  @Column({ name: 'estimated_cost_minor', type: 'bigint', nullable: true })
  estimatedCostMinor!: string | null;

  @Column({ name: 'currency_code', type: 'char', length: 3 })
  currencyCode!: ECurrencyCode;

  @Column({ name: 'is_notifiable', type: 'boolean' })
  isNotifiable!: boolean;

  @Column({
    name: 'authority_notified_at',
    type: 'timestamptz',
    nullable: true,
  })
  authorityNotifiedAt!: Date | null;

  @Column({
    name: 'authority_name',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  authorityName!: string | null;

  @Column({
    name: 'authority_reference',
    type: 'varchar',
    length: 100,
    nullable: true,
  })
  authorityReference!: string | null;

  @Column({ name: 'reported_at', type: 'timestamptz' })
  reportedAt!: Date;

  @Column({ name: 'reported_by_id', type: 'varchar', length: 26 })
  reportedById!: string;
  @ManyToOne(() => CompanyUser, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'reported_by_id', referencedColumnName: 'id' })
  reportedBy!: CompanyUser;

  @Column({ name: 'reported_by_party_id', type: 'varchar', length: 26 })
  reportedByPartyId!: string;
  @ManyToOne(() => ContractParty, { onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'reported_by_party_id', referencedColumnName: 'id' })
  reportedByParty!: ContractParty;

  @Column({
    name: 'investigation_started_at',
    type: 'timestamptz',
    nullable: true,
  })
  investigationStartedAt!: Date | null;

  @Column({
    name: 'investigated_by_id',
    type: 'varchar',
    length: 26,
    nullable: true,
  })
  investigatedById!: string | null;

  @Column({
    name: 'submitted_for_closure_at',
    type: 'timestamptz',
    nullable: true,
  })
  submittedForClosureAt!: Date | null;

  @Column({ name: 'closed_at', type: 'timestamptz', nullable: true })
  closedAt!: Date | null;

  @Column({ name: 'closed_by_id', type: 'varchar', length: 26, nullable: true })
  closedById!: string | null;

  @Column({ name: 'closure_note', type: 'text', nullable: true })
  closureNote!: string | null;

  @Column({ name: 'return_reason', type: 'text', nullable: true })
  returnReason!: string | null;
}
