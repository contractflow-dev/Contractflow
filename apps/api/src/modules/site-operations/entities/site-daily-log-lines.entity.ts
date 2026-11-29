import { Column, Entity, JoinColumn, ManyToOne } from 'typeorm';
import { EEquipmentCondition } from '@contractflow/contracts-schema';
import { Contract } from '../../contract/entities/contract.entity';
import { BaseCustomEntity } from '../../cross-cutting/entities/base-custom.entity';
import { DocumentVersion } from '../../cross-cutting/entities/document-version.entity';
import { Document } from '../../cross-cutting/entities/document.entity';
import { SiteDailyLog } from './site-daily-log.entity';

/**
 * The lines of a daily log. They change only while the log is a draft
 * (trigger site_daily_log_lines_fixed) and follow it on delete.
 */
abstract class DailyLogLine extends BaseCustomEntity {
  @Column({ name: 'contract_id', type: 'varchar', length: 26 })
  contractId!: string;
  @ManyToOne(() => Contract, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contract_id', referencedColumnName: 'id' })
  contract!: Contract;

  @Column({ name: 'site_daily_log_id', type: 'varchar', length: 26 })
  siteDailyLogId!: string;
  @ManyToOne(() => SiteDailyLog, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'site_daily_log_id', referencedColumnName: 'id' })
  siteDailyLog!: SiteDailyLog;
}

@Entity('site_daily_log_labour')
export class SiteDailyLogLabour extends DailyLogLine {
  @Column({ name: 'trade', type: 'varchar', length: 100 })
  trade!: string;

  @Column({ name: 'worker_count', type: 'int' })
  workerCount!: number;

  @Column({ name: 'minutes_worked', type: 'int' })
  minutesWorked!: number;

  @Column({ name: 'remarks', type: 'text', nullable: true })
  remarks!: string | null;
}

@Entity('site_daily_log_equipment')
export class SiteDailyLogEquipment extends DailyLogLine {
  @Column({ name: 'equipment_name', type: 'varchar', length: 150 })
  equipmentName!: string;

  @Column({
    name: 'equipment_tag',
    type: 'varchar',
    length: 60,
    nullable: true,
  })
  equipmentTag!: string | null;

  @Column({ name: 'quantity', type: 'int' })
  quantity!: number;

  @Column({ name: 'minutes_operated', type: 'int' })
  minutesOperated!: number;

  @Column({ name: 'minutes_idle', type: 'int' })
  minutesIdle!: number;

  @Column({ name: 'condition', type: 'enum', enum: EEquipmentCondition })
  condition!: EEquipmentCondition;

  @Column({ name: 'remarks', type: 'text', nullable: true })
  remarks!: string | null;
}

@Entity('site_daily_log_visitor')
export class SiteDailyLogVisitor extends DailyLogLine {
  @Column({ name: 'first_name', type: 'varchar', length: 100 })
  firstName!: string;

  @Column({ name: 'last_name', type: 'varchar', length: 100 })
  lastName!: string;

  @Column({
    name: 'organization',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  organization!: string | null;

  @Column({ name: 'purpose', type: 'varchar', length: 255, nullable: true })
  purpose!: string | null;

  /** Time of day on the log date. */
  @Column({ name: 'time_in', type: 'time' })
  timeIn!: string;

  @Column({ name: 'time_out', type: 'time', nullable: true })
  timeOut!: string | null;
}

/** A photo or document of a daily log, at the version attached. */
@Entity('site_daily_log_attachment')
export class SiteDailyLogAttachment extends DailyLogLine {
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
