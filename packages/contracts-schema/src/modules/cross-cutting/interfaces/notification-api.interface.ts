import type { AssignableContractWorkspace } from "../../contract/interfaces/contract-api.interface.js";
import type { ContractActivityAction } from "./activity-api.interface.js";

/**
 * One of the signed-in person's notifications, in the company named by
 * X-Company-Id (`GET /api/company/notifications`). It is built from one
 * activity entry: `action`, `entityType` and `entityId` say what happened to
 * which record, so the web app builds the link the same way the activity
 * timeline does. `title` and `body` are fixed wording with references only.
 */
export interface NotificationItem {
  id: string;
  contractId: string;
  action: ContractActivityAction;
  /** The workspace the record belongs to; null for contract-wide actions. */
  workspace: AssignableContractWorkspace | null;
  entityType: string;
  entityId: string;
  title: string;
  body: string;
  /** ISO 8601. */
  createdAt: string;
  /** ISO 8601; null while unread. */
  readAt: string | null;
}

/** `GET /api/company/notifications` query parameters. */
export interface NotificationListQuery {
  page?: number;
  /** At most `MAX_NOTIFICATION_PAGE_LIMIT`. */
  limit?: number;
  /** Only unread notifications. */
  unread?: boolean;
}

export const MAX_NOTIFICATION_PAGE_LIMIT = 50;

/** `GET /api/company/notifications/unread-count`. */
export interface NotificationUnreadCount {
  count: number;
}
