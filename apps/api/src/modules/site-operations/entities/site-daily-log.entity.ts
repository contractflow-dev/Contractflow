import { Entity, Column, ManyToOne, JoinColumn } from 'typeorm';
import {
  ESiteDailyLogStatus,
  EWeatherCondition,
} from '@contractflow/contracts-schema';
import { Contract } from '../../contract/entities/contract.entity';
import { ContractParty } from '../../contract/entities/contract-party.entity';
import { BaseCustomEntity } from '../../cross-cutting/entities/base-custom.entity';
import { CompanyUser } from '../../identity/entities/company-user.entity';
import { ContractSite } from './contract-site.entity';

/**
 * One day's log for one site, written by the contractor. A submitted log
 * never changes (trigger site_daily_log_fixed): a correction is a new
 * version that supersedes it.
 */
@Entity('site_daily_log')
export class SiteDailyLog extends BaseCustomEntity {
  @Column({ name: 'contract_id', type: 'varchar', length: 26 })
  contractId!: string;
  @ManyToOne(() => Contract, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contract_id', referencedColumnName: 'id' })
  contract!: Contract;

  @Column({ name: 'contract_site_id', type: 'varchar', length: 26 })
  contractSiteId!: string;
  @ManyToOne(() => ContractSite, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contract_site_id', referencedColumnName: 'id' })
  contractSite!: ContractSite;

  /** The contractor's party, which wrote the log. */
  @Column({ name: 'contract_party_id', type: 'varchar', length: 26 })
  contractPartyId!: string;
  @ManyToOne(() => ContractParty, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contract_party_id', referencedColumnName: 'id' })
  contractParty!: ContractParty;

  @Column({ name: 'log_date', type: 'date' })
  logDate!: string;

  @Column({
    name: 'status',
    type: 'enum',
    enum: ESiteDailyLogStatus,
    enumName: 'site_daily_log_status_enum',
  })
  status!: ESiteDailyLogStatus;

  @Column({ name: 'version', type: 'int' })
  version!: number;

  @Column({
    name: 'supersedes_log_id',
    type: 'varchar',
    length: 26,
    nullable: true,
  })
  supersedesLogId!: string | null;

  @Column({ name: 'correction_reason', type: 'text', nullable: true })
  correctionReason!: string | null;

  @Column({
    name: 'weather_condition',
    type: 'enum',
    enum: EWeatherCondition,
  })
  weatherCondition!: EWeatherCondition;

  @Column({ name: 'temperature_celsius', type: 'smallint', nullable: true })
  temperatureCelsius!: number | null;

  @Column({ name: 'weather_delay_minutes', type: 'int' })
  weatherDelayMinutes!: number;

  @Column({ name: 'delay_minutes', type: 'int' })
  delayMinutes!: number;

  @Column({ name: 'delay_cause', type: 'text', nullable: true })
  delayCause!: string | null;

  @Column({ name: 'work_performed', type: 'text' })
  workPerformed!: string;

  @Column({ name: 'work_planned_next', type: 'text', nullable: true })
  workPlannedNext!: string | null;

  @Column({ name: 'issues_and_delays', type: 'text', nullable: true })
  issuesAndDelays!: string | null;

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
  companyUser!: CompanyUser | null;
}
