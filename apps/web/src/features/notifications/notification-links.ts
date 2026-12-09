import type { NotificationItem } from "@contractflow/contracts-schema";
import { contractWorkspaceHref } from "@/features/contracts/contract-workspaces";

/** The Notifications page. */
export const NOTIFICATIONS_PATH = "/dashboards/notifications";

/**
 * Where a notification opens. Built from the notification's contract,
 * workspace and record, never from stored text, like the activity
 * timeline's links. The record's own page decides what the reader may see
 * there.
 *
 * A notification names its own record only, so a payment opens the payments
 * list and a corrective action the list or incident page where it is shown.
 * An HSE notification's workspace is where its reader can enter: HSE, or
 * Project for site staff.
 */
export function notificationHref(
  notification: Pick<
    NotificationItem,
    "action" | "contractId" | "workspace" | "entityType" | "entityId"
  >,
): string {
  const { action, contractId, workspace, entityType, entityId } = notification;
  const record = encodeURIComponent(entityId);
  const contract = `/dashboards/contracts/${encodeURIComponent(contractId)}`;
  const hseOrProject = workspace === "project" ? "project" : "hse";
  switch (entityType) {
    case "milestone":
      return `${contractWorkspaceHref(contractId, "project", "milestones")}/${record}`;
    case "contract_variation":
      // Company Administrators give the second approval on their own page.
      return action === "variation.second_approval_requested"
        ? `${contract}/variation-approvals/${record}`
        : `${contractWorkspaceHref(contractId, "project", "variations")}/${record}`;
    case "contract_stage":
      return contractWorkspaceHref(contractId, "project", "stages");
    case "invoice":
      return `${contractWorkspaceHref(contractId, "finance", "invoices")}/${record}`;
    case "payment":
      return contractWorkspaceHref(contractId, "finance", "payments");
    case "incident":
      return `${contractWorkspaceHref(contractId, hseOrProject, "incidents")}/${record}`;
    case "hse_corrective_action":
      // Site staff see corrective actions on the incidents they belong to.
      return hseOrProject === "project"
        ? contractWorkspaceHref(contractId, "project", "incidents")
        : contractWorkspaceHref(contractId, "hse", "corrective-actions");
    case "hse_inspection":
      return `${contractWorkspaceHref(contractId, "hse", "inspections")}/${record}`;
    default:
      // Contract-wide: a status change, a new role, an invitation's answer.
      return contract;
  }
}
