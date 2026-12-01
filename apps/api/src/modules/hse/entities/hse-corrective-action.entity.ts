import { Column, Entity, JoinColumn, ManyToOne } from 'typeorm';
import {
  EHseActionStatus,
  EHseCorrectiveActionPriority,
} from '@contractflow/contracts-schema';
import { Contract } from '../../contract/entities/contract.entity';
import { BaseCustomEntity } from '../../cross-cutting/entities/base-custom.entity';
import { CompanyUser } from '../../identity/entities/company-user.entity';
import { HseIncident } from './hse-incident.entity';
import { HseInspectionFinding } from './hse-inspection-finding.entity';

/**
 * What must change after an incident (or an inspection finding): raised and
 * completed by the contractor's HSE role, verified by the client's HSE
 * Manager. Fixed once verified or cancelled (trigger
 * hse_corrective_action_decided).
 */
@Entity('hse_corrective_action')
export class HseCorrectiveAction extends BaseCustomEntity {
  @Column({ name: 'contract_id', type: 'varchar', length: 26 })
  contractId!: string;
  @ManyToOne(() => Contract, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contract_id', referencedColumnName: 'id' })
  contract!: Contract;

  @Column({
    name: 'hse_incident_id',
    type: 'varchar',
    length: 26,
    nullable: true,
  })
  hseIncidentId!: string | null;
  @ManyToOne(() => HseIncident, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'hse_incident_id', referencedColumnName: 'id' })
  hseIncident!: HseIncident | null;

  @Column({
    name: 'hse_inspection_finding_id',
    type: 'varchar',
    length: 26,
    nullable: true,
  })
  hseInspectionFindingId!: string | null;
  @ManyToOne(() => HseInspectionFinding, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'hse_inspection_finding_id', referencedColumnName: 'id' })
  hseInspectionFinding!: HseInspectionFinding | null;

  @Column({ name: 'assigned_to_company_user_id', type: 'varchar', length: 26 })
  assignedToCompanyUserId!: string;
  @ManyToOne(() => CompanyUser, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'assigned_to_company_user_id',
    referencedColumnName: 'id',
  })
  assignedTo!: CompanyUser;

  @Column({ name: 'description', type: 'text' })
  description!: string;

  @Column({
    name: 'priority',
    type: 'enum',
    enum: EHseCorrectiveActionPriority,
  })
  priority!: EHseCorrectiveActionPriority;

  @Column({
    name: 'status',
    type: 'enum',
    enum: EHseActionStatus,
    enumName: 'hse_corrective_action_status_enum',
  })
  status!: EHseActionStatus;

  @Column({ name: 'due_date', type: 'date' })
  dueDate!: string;

  @Column({ name: 'created_by_id', type: 'varchar', length: 26 })
  createdById!: string;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt!: Date | null;

  @Column({
    name: 'completed_by_id',
    type: 'varchar',
    length: 26,
    nullable: true,
  })
  completedById!: string | null;

  @Column({ name: 'completion_note', type: 'text', nullable: true })
  completionNote!: string | null;

  @Column({ name: 'verified_at', type: 'timestamptz', nullable: true })
  verifiedAt!: Date | null;

  @Column({
    name: 'verified_by_id',
    type: 'varchar',
    length: 26,
    nullable: true,
  })
  verifiedById!: string | null;

  @Column({ name: 'return_reason', type: 'text', nullable: true })
  returnReason!: string | null;

  @Column({ name: 'cancelled_at', type: 'timestamptz', nullable: true })
  cancelledAt!: Date | null;

  @Column({
    name: 'cancelled_by_id',
    type: 'varchar',
    length: 26,
    nullable: true,
  })
  cancelledById!: string | null;

  @Column({ name: 'cancellation_reason', type: 'text', nullable: true })
  cancellationReason!: string | null;
}
