import type { NotificationItem } from "@contractflow/contracts-schema";
import { contractWorkspaceHref } from "@/features/contracts/contract-workspaces";

/** The Notifications page. */
export const NOTIFICATIONS_PATH = "/dashboards/notifications";

/**
 * Where a notification opens. Built from the notification's contract and
 * record, never from stored text, like the activity timeline's links. The
 * record's own page decides what the reader may see there.
 */
export function notificationHref(
  notification: Pick<
    NotificationItem,
    "contractId" | "entityType" | "entityId"
  >,
): string {
  const { contractId, entityType, entityId } = notification;
  const record = encodeURIComponent(entityId);
  switch (entityType) {
    case "milestone":
      return `${contractWorkspaceHref(contractId, "project", "milestones")}/${record}`;
    case "variation":
      return `${contractWorkspaceHref(contractId, "project", "variations")}/${record}`;
    case "contract_stage":
      return contractWorkspaceHref(contractId, "project", "stages");
    default:
      // Contract-wide: a status change, a new role.
      return `/dashboards/contracts/${encodeURIComponent(contractId)}`;
  }
}
