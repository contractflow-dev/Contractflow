import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * The notification dispatcher's cursor: the last `activity_log.id` it has
 * turned into notifications. One row, id 1 (NotificationsInbox1795100000000).
 */
@Entity('notification_dispatch_state')
export class NotificationDispatchState {
  @PrimaryColumn({ name: 'id', type: 'smallint' })
  id!: number;

  @Column({
    name: 'last_activity_log_id',
    type: 'varchar',
    length: 36,
    nullable: true,
  })
  lastActivityLogId!: string | null;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
