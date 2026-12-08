import { Column, Entity } from 'typeorm';
import type { NotificationSubject } from '@contractflow/contracts-schema';
import { BaseCustomEntity } from './base-custom.entity';

/**
 * One workflow notification for one member, made from one contract activity
 * entry (`notification_processed` records which entries are done). Unique
 * per (activity entry, recipient). Personal: only its recipient reads it,
 * and only reading changes it (`read_at`).
 */
@Entity('notification')
export class Notification extends BaseCustomEntity {
  /** The recipient's company (composite foreign key with the membership). */
  @Column({ name: 'company_id', type: 'varchar', length: 26 })
  companyId!: string;

  @Column({ name: 'recipient_company_user_id', type: 'varchar', length: 26 })
  recipientCompanyUserId!: string;

  @Column({ name: 'contract_id', type: 'varchar', length: 26 })
  contractId!: string;

  /** As it was when notified. */
  @Column({ name: 'contract_reference', type: 'varchar', length: 40 })
  contractReference!: string;

  @Column({ name: 'source_activity_id', type: 'varchar', length: 26 })
  sourceActivityId!: string;

  @Column({ name: 'action', type: 'varchar', length: 100 })
  action!: string;

  @Column({ name: 'title', type: 'varchar', length: 255 })
  title!: string;

  @Column({ name: 'body', type: 'varchar', length: 600 })
  body!: string;

  @Column({ name: 'needs_action', type: 'boolean' })
  needsAction!: boolean;

  @Column({ name: 'subject', type: 'jsonb', nullable: true })
  subject!: NotificationSubject | null;

  @Column({ name: 'read_at', type: 'timestamptz', nullable: true })
  readAt!: Date | null;
}
