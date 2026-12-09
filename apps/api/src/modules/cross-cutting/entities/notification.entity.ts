import { Check, Column, Entity, JoinColumn, ManyToOne } from 'typeorm';
import type { AssignableContractWorkspace } from '@contractflow/contracts-schema';
import { Contract } from '../../contract/entities/contract.entity';
import { AppUser } from '../../identity/entities/app-user.entity';
import { Company } from '../../identity/entities/company.entity';
import type { INotificationEntity } from '../interfaces/notification.interface';
import { ActivityLog } from './activity-log.entity';
import { BaseCustomEntity } from './base-custom.entity';

/** See NotificationsInbox1795100000000. */
@Entity('notification')
@Check(
  'ck_notification_entity_id_ulid',
  `"entity_id" ~* '^[0-7][0-9A-HJKMNP-TV-Z]{25}$'`,
)
export class Notification
  extends BaseCustomEntity
  implements INotificationEntity
{
  @Column({ name: 'recipient_user_id', type: 'varchar', length: 26 })
  recipientUserId!: string;

  @ManyToOne(() => AppUser, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'recipient_user_id', referencedColumnName: 'id' })
  recipient!: AppUser;

  @Column({ name: 'company_id', type: 'varchar', length: 26 })
  companyId!: string;

  @ManyToOne(() => Company, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'company_id', referencedColumnName: 'id' })
  company!: Company;

  @Column({ name: 'contract_id', type: 'varchar', length: 26 })
  contractId!: string;

  @ManyToOne(() => Contract, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contract_id', referencedColumnName: 'id' })
  contract!: Contract;

  @Column({ name: 'activity_log_id', type: 'varchar', length: 26 })
  activityLogId!: string;

  @ManyToOne(() => ActivityLog, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'activity_log_id', referencedColumnName: 'id' })
  activityLog!: ActivityLog;

  @Column({ name: 'action', type: 'varchar', length: 100 })
  action!: string;

  @Column({ name: 'workspace', type: 'varchar', length: 20, nullable: true })
  workspace!: AssignableContractWorkspace | null;

  @Column({ name: 'title', type: 'varchar', length: 255 })
  title!: string;

  @Column({ name: 'body', type: 'text' })
  body!: string;

  @Column({ name: 'entity_type', type: 'varchar', length: 60 })
  entityType!: string;

  @Column({ name: 'entity_id', type: 'varchar', length: 26 })
  entityId!: string;

  @Column({ name: 'read_at', type: 'timestamptz', nullable: true })
  readAt!: Date | null;
}
