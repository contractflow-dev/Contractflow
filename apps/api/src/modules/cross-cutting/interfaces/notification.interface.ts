import type { AssignableContractWorkspace } from '@contractflow/contracts-schema';

/**
 * One person's notice of one activity entry, in the company they were
 * notified as. Unread while `readAt` is null.
 */
export interface INotificationEntity {
  recipientUserId: string;
  companyId: string;
  contractId: string;
  activityLogId: string;
  action: string;
  workspace: AssignableContractWorkspace | null;
  title: string;
  body: string;
  entityType: string;
  entityId: string;
  readAt: Date | null;
}
