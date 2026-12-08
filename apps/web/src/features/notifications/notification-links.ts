import type { WorkflowNotification } from "@contractflow/contracts-schema";
import { contractWorkspaceHref } from "@/features/contracts/contract-workspaces";

/**
 * Where a notification opens: the record it is about, on the page where the
 * recipient acts on it. The paths match the workspace pages' own helpers
 * (`milestoneHref`, `invoiceHref`, `incidentHref` and so on), which live in
 * component files too heavy for the header to import; a test keeps them in
 * step.
 */
export function notificationHref(
  notification: Pick<WorkflowNotification, "action" | "contractId" | "subject">,
): string {
  const { contractId, subject } = notification;
  const id = (value: string) => encodeURIComponent(value);
  const contract = `/dashboards/contracts/${id(contractId)}`;
  if (!subject) return contract;

  switch (subject.type) {
    case "milestone":
      return `${contractWorkspaceHref(contractId, "project", "milestones")}/${id(subject.id)}`;
    case "variation":
      // Company Administrators give the second approval on their own page.
      return notification.action === "variation.second_approval_requested"
        ? `${contract}/variation-approvals/${id(subject.id)}`
        : `${contractWorkspaceHref(contractId, "project", "variations")}/${id(subject.id)}`;
    case "invoice":
      return `${contractWorkspaceHref(contractId, "finance", "invoices")}/${id(subject.id)}`;
    case "payment":
      // A payment is shown on its invoice.
      return subject.invoiceId
        ? `${contractWorkspaceHref(contractId, "finance", "invoices")}/${id(subject.invoiceId)}`
        : contractWorkspaceHref(contractId, "finance", "payments");
    case "incident":
      return `${contractWorkspaceHref(contractId, subject.workspace, "incidents")}/${id(subject.id)}`;
    case "corrective_action":
      if (subject.incidentId) {
        return `${contractWorkspaceHref(contractId, subject.workspace, "incidents")}/${id(subject.incidentId)}`;
      }
      // Inspections are kept in the HSE workspace only.
      if (subject.workspace === "hse") {
        return subject.inspectionId
          ? `${contractWorkspaceHref(contractId, "hse", "inspections")}/${id(subject.inspectionId)}`
          : contractWorkspaceHref(contractId, "hse", "corrective-actions");
      }
      return contractWorkspaceHref(contractId, "project");
  }
}
