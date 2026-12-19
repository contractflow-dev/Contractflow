import {
  CONTRACT_ACTIVITY_ACTIONS,
  type ContractActivityAction,
} from "@contractflow/contracts-schema";
import { humanizeEnumValue } from "@/lib/format";
import type { ContractActivityItem } from "@/services/contractApi";
import {
  CONTRACT_SECTIONS,
  isRestrictedContractSection,
  type ContractSection,
  type RestrictedContractSection,
} from "../contract-sections";
import { CONTRACT_WORKSPACES } from "../contract-workspaces";

/**
 * Status changes are written to both the status history and the activity
 * log. The status history is the complete record (it covers every party), so
 * the timeline leaves these entries out instead of listing them twice.
 */
export const STATUS_CHANGE_ACTION = "contract.status_transitioned";

export type ActivityCategory =
  | "contract"
  | "project"
  | "variations"
  | "siteLogs"
  | "invoices"
  | "payments"
  | "hse"
  | "documents"
  | "roles"
  | "parties"
  | "sites"
  | "signatories";

/** The action filter's groups. */
export const CATEGORY: Record<ActivityCategory, { label: string }> = {
  contract: { label: "Contract" },
  project: { label: "Stages and milestones" },
  variations: { label: "Variations" },
  siteLogs: { label: "Daily site logs" },
  invoices: { label: "Invoices" },
  payments: { label: "Payments" },
  hse: { label: "Incidents and inspections" },
  documents: { label: "Documents" },
  roles: { label: "Roles" },
  parties: { label: "Parties" },
  sites: { label: "Sites" },
  signatories: { label: "Signatories" },
};

/** Readable names for the actions the API currently records. */
const ACTION_LABEL: Record<string, string> = {
  "contract.created": "Contract created",
  "contract.updated": "Contract details updated",
  "contract.workspaces_added": "Workspaces added",
  "contract.workspaces_removed": "Workspaces removed",
  "contract.deleted": "Contract archived",
  "contract.restored": "Contract restored",
  "contract.subcontract_created": "Subcontract created",
  "contract.site_created": "Site added",
  "contract.site_updated": "Site updated",
  "contract.signatory_recorded": "Signatory recorded",
  "contract.party_invitation_created": "Company invited",
  "contract.party_invitation_revoked": "Company invitation revoked",
  "contract.party_invitation_accepted": "Contract invitation accepted",
  "contract.party_invitation_rejected": "Contract invitation declined",
  "contract.role_assigned": "Contract role assigned",
  "contract.role_revoked": "Contract role revoked",
  "contract.role_invitation_created": "Role invitation sent",
  "contract.role_invitation_revoked": "Role invitation revoked",
  "contract.workspace_admin_granted": "Workspace Admin rights granted",
  "contract.workspace_admin_revoked": "Workspace Admin rights revoked",
  "document.upload_initiated": "Document upload started",
  "document.upload_completed": "Document uploaded",
  "document.upload_failed": "Document upload failed",
  "document.version_added": "New document version",
  "document.downloaded": "Document downloaded",
  "document.deleted": "Document deleted",
  "stage.created": "Stage created",
  "stage.updated": "Stage plan changed",
  "stage.status_changed": "Stage status changed",
  "stage.applicability_changed": "Stage applicability changed",
  "stage.completed": "Stage completed",
  "milestone.created": "Milestone created",
  "milestone.updated": "Milestone plan changed",
  "milestone.started": "Milestone work started",
  "milestone.submitted": "Milestone submitted for review",
  "milestone.resubmitted": "Milestone resubmitted for review",
  "milestone.evidence_attached": "Completion evidence attached",
  "milestone.approved": "Milestone approved",
  "milestone.partially_approved": "Milestone partially approved",
  "milestone.rejected": "Milestone rejected",
  "milestone.outstanding_items_updated": "Outstanding work accepted",
  "milestone.completed": "Milestone completed",
  "variation.created": "Variation drafted",
  "variation.updated": "Variation changed",
  "variation.submitted": "Variation submitted",
  "variation.review_started": "Variation review started",
  "variation.information_requested":
    "More information requested on a variation",
  "variation.resubmitted": "Variation resubmitted",
  "variation.second_approval_requested": "Variation sent for second approval",
  "variation.approved": "Variation approved",
  "variation.rejected": "Variation rejected",
  "variation.withdrawn": "Variation withdrawn",
  "contract.value_adjusted": "Contract value changed by a variation",
  "contract.end_date_revised": "Revised end date changed by a variation",
  "site_log.created": "Daily log started",
  "site_log.updated": "Daily log changed",
  "site_log.submitted": "Daily log submitted",
  "site_log.draft_discarded": "Draft daily log discarded",
  "site_log.correction_started": "Daily log correction started",
  "site_log.corrected": "Corrected daily log submitted",
  "invoice.created": "Invoice drafted",
  "invoice.updated": "Draft invoice changed",
  "invoice.submitted": "Invoice submitted",
  "invoice.certified": "Invoice certified",
  "invoice.rejected": "Invoice rejected",
  "invoice.draft_discarded": "Draft invoice discarded",
  "payment.recorded": "Payment recorded",
  "payment.approved": "Payment approved",
  "payment.rejected": "Payment rejected",
  "payment.cancelled": "Payment cancelled",
  "payment.receipt_confirmed": "Payment receipt confirmed",
  "incident.reported": "Incident reported",
  "incident.investigation_started": "Incident investigation started",
  "incident.updated": "Incident investigation updated",
  "incident.people_updated": "People involved updated",
  "incident.submitted_for_closure": "Incident submitted for closure",
  "incident.returned": "Incident returned to the investigation",
  "incident.closed": "Incident closed",
  "corrective_action.raised": "Corrective action raised",
  "corrective_action.completed": "Corrective action completed",
  "corrective_action.verified": "Corrective action verified",
  "corrective_action.returned": "Corrective action sent back",
  "corrective_action.cancelled": "Corrective action cancelled",
  "inspection.scheduled": "Inspection scheduled",
  "inspection.updated": "Inspection updated",
  "inspection.started": "Inspection started",
  "inspection.finding_recorded": "Inspection finding recorded",
  "inspection.finding_updated": "Inspection finding updated",
  "inspection.finding_removed": "Inspection finding removed",
  "inspection.completed": "Inspection completed",
  "inspection.cancelled": "Inspection cancelled",
};

/** The category an action belongs to, from its name. */
export function activityCategory(action: string): ActivityCategory {
  if (action.startsWith("document.")) return "documents";
  if (action.startsWith("site_log.")) return "siteLogs";
  if (action.startsWith("invoice.")) return "invoices";
  if (action.startsWith("payment.")) return "payments";
  if (
    action.startsWith("incident.") ||
    action.startsWith("inspection.") ||
    action.startsWith("corrective_action.")
  )
    return "hse";
  if (
    action.startsWith("variation.") ||
    action === "contract.value_adjusted" ||
    action === "contract.end_date_revised"
  ) {
    return "variations";
  }
  if (action.startsWith("stage.") || action.startsWith("milestone.")) {
    return "project";
  }
  if (/role|workspace_admin/.test(action)) return "roles";
  if (action.includes("party_invitation")) return "parties";
  if (action.includes("site_")) return "sites";
  if (action.includes("signatory")) return "signatories";
  return "contract";
}

export function isActivityAction(
  value: string,
): value is ContractActivityAction {
  return (CONTRACT_ACTIVITY_ACTIONS as readonly string[]).includes(value);
}

/**
 * The label for an action. An action added to the API later still reads as
 * words (`contract.milestone_added` becomes "Milestone added"), never as the
 * raw identifier.
 */
export function activityLabel(action: string): string {
  return (
    ACTION_LABEL[action] ??
    humanizeEnumValue(action.slice(action.indexOf(".") + 1))
  );
}

/**
 * Who acted: "You" for the viewer's own membership, otherwise the name the
 * API resolved within the viewer's company. Without one (the API returns
 * null), it falls back to the company rather than inventing a name.
 */
export function activityActor(
  entry: Pick<ContractActivityItem, "actorUserId" | "actorName">,
  viewer?: { membershipId: string; companyName: string },
): string {
  if (viewer && entry.actorUserId === viewer.membershipId) return "You";
  const name = entry.actorName?.trim();
  if (name) return name;
  return viewer?.companyName
    ? `A member of ${viewer.companyName}`
    : "A member of your company";
}

/**
 * Where each action's records are listed in this contract. The link always
 * stays in the contract that is open: it is built from the action and the
 * current contract, never from an entry's `entityId` (a generated id, not the
 * record's). Each section loads its records through its own guarded API.
 *
 * Left out on purpose: contract-level actions (created, details updated,
 * archived, restored, workspaces removed, status changed, subcontract
 * created), whose record is the
 * contract already open, and
 * `document.deleted`, whose document no longer exists.
 */
const ACTION_SECTION: Partial<Record<ContractActivityAction, ContractSection>> =
  {
    "contract.site_created": "sites",
    "contract.site_updated": "sites",
    "contract.signatory_recorded": "signatories",
    "contract.party_invitation_created": "parties",
    "contract.party_invitation_revoked": "parties",
    "contract.party_invitation_accepted": "parties",
    "contract.party_invitation_rejected": "parties",
    "contract.role_assigned": "roles",
    "contract.role_revoked": "roles",
    "contract.role_invitation_created": "roles",
    "contract.role_invitation_revoked": "roles",
    "contract.workspace_admin_granted": "roles",
    "contract.workspace_admin_revoked": "roles",
    "document.upload_initiated": "documents",
    "document.upload_completed": "documents",
    "document.upload_failed": "documents",
    "document.version_added": "documents",
    "document.downloaded": "documents",
  };

/** Whether the viewer can use each restricted section; undefined = unknown. */
export type ActivitySectionAccess = Partial<
  Record<RestrictedContractSection, boolean | undefined>
>;

/**
 * The section an entry links to, or null. A restricted section (roles, sites,
 * signatories) is offered only when the viewer can use it, like its tab; the
 * API decides access either way.
 */
export function activityDestination(
  action: string,
  access: ActivitySectionAccess = {},
): ContractSection | null {
  const section = isActivityAction(action) ? ACTION_SECTION[action] : undefined;
  if (!section) return null;
  if (isRestrictedContractSection(section) && access[section] !== true) {
    return null;
  }
  return section;
}

export function sectionLabel(section: ContractSection): string {
  return CONTRACT_SECTIONS.find(({ id }) => id === section)?.label ?? section;
}

/** The workspace an entry changed, or the whole contract. */
export function activityWhere(
  workspace: ContractActivityItem["workspace"],
): string {
  if (!workspace) return "Whole contract";
  return (
    CONTRACT_WORKSPACES.find(({ id }) => id === workspace)?.label ??
    humanizeEnumValue(workspace)
  );
}

/** The record kinds named by an action's first part, such as `invoice.`. */
const AFFECTED_BY_PREFIX: Record<string, string> = {
  stage: "Stage",
  milestone: "Milestone",
  variation: "Variation",
  site_log: "Daily site log",
  invoice: "Invoice",
  payment: "Payment",
  incident: "Incident",
  inspection: "Inspection",
  corrective_action: "Corrective action",
  document: "Document",
};

/** The same for `contract.` actions, by what they're about. */
const AFFECTED_BY_CATEGORY: Partial<Record<ActivityCategory, string>> = {
  roles: "Contract role",
  parties: "Company invitation",
  sites: "Site",
  signatories: "Signatory",
};

/**
 * The kind of record an action changed, such as "Invoice". Its name isn't
 * among the API's fields; the entry's summary says which one it was.
 */
export function activityAffected(action: string): string {
  return (
    AFFECTED_BY_PREFIX[action.slice(0, action.indexOf("."))] ??
    AFFECTED_BY_CATEGORY[activityCategory(action)] ??
    "Contract"
  );
}

/** Actions that carry a reason, and what that reason is. */
export function activityReasonLabel(action: string): string {
  if (action === "stage.updated" || action === "milestone.updated") {
    // A planning change records a reason only when it overrode the dates.
    return "Date override reason";
  }
  if (action === "milestone.rejected") return "Rejection reason";
  if (action === "milestone.partially_approved")
    return "Partial approval reason";
  return "Reason";
}
