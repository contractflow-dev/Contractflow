export type ContractActivityTargetType =
  | "contract_site"
  | "contract_party"
  | "contract_party_invitation"
  | "contract_role_assignment"
  | "contract_role_invitation"
  | "document";

export type ContractActivityTargetSection =
  "parties" | "roles" | "sites" | "signatories" | "documents";

/** A contract workspace an activity entry can belong to. */
export type ContractActivityWorkspace = "project" | "hse" | "finance";

export interface ContractActivityTarget {
  type: ContractActivityTargetType;
  id: string;
  section: ContractActivityTargetSection;
  versionId?: string;
  workspace?: "project" | "hse" | "finance";
}

/**
 * One entry of `GET /contract/activity`: an action that a member of the
 * caller's own company took on the contract. The API returns only the caller
 * company's entries, and keeps request details and change sets internal.
 */
export interface ContractActivityItem {
  id: string;
  /** Dotted action name, such as `contract.site_created` or `document.deleted`. */
  action: string;
  entityType: string;
  /**
   * The affected record's id. Entries written before record ids were stored
   * hold a generated UUID here instead.
   */
  entityId: string;
  /** The workspace whose content changed; null for contract-wide entries. */
  workspace: ContractActivityWorkspace | null;
  /** The explanation given for the action, where one was asked for. */
  reason: string | null;
  /** A sentence the API wrote when the action happened. */
  summary: string;
  /** The acting company membership (`company_user.id`), not the user id. */
  actorUserId: string;
  /**
   * The acting member's "First Last". Resolved only within the caller's own
   * company; null when the actor can't be resolved there or has no name.
   */
  actorName: string | null;
  /** A safe, authorization-neutral reference to the affected record. */
  target: ContractActivityTarget | null;
  /** ISO 8601 timestamp. */
  occurredAt: string;
}

/**
 * Every action the API writes, or once wrote, to a contract's activity log.
 * The API accepts only these as the `action` filter; a unit test in the API
 * keeps this list in step with the actions its services write.
 * `contract.subcontract_created` is no longer written (subcontracts are
 * retired) but stays so older entries can still be found.
 */
export const CONTRACT_ACTIVITY_ACTIONS = [
  "contract.created",
  "contract.updated",
  "contract.workspaces_added",
  "contract.workspaces_removed",
  "contract.status_transitioned",
  "contract.deleted",
  "contract.restored",
  "contract.subcontract_created",
  "contract.site_created",
  "contract.site_updated",
  "contract.signatory_recorded",
  "contract.party_invitation_created",
  "contract.party_invitation_revoked",
  "contract.party_invitation_accepted",
  "contract.party_invitation_rejected",
  "contract.role_assigned",
  "contract.role_revoked",
  "contract.role_invitation_created",
  "contract.role_invitation_revoked",
  "contract.workspace_admin_granted",
  "contract.workspace_admin_revoked",
  "document.upload_initiated",
  "document.upload_completed",
  "document.upload_failed",
  "document.version_added",
  "document.downloaded",
  "document.deleted",
  "stage.created",
  "stage.updated",
  "stage.status_changed",
  "stage.applicability_changed",
  "stage.completed",
  "milestone.created",
  "milestone.updated",
  "milestone.started",
  "milestone.submitted",
  "milestone.resubmitted",
  "milestone.evidence_attached",
  "milestone.approved",
  "milestone.partially_approved",
  "milestone.rejected",
  "milestone.outstanding_items_updated",
  "milestone.completed",
  "variation.created",
  "variation.updated",
  "variation.submitted",
  "variation.review_started",
  "variation.information_requested",
  "variation.resubmitted",
  "variation.second_approval_requested",
  "variation.approved",
  "variation.rejected",
  "variation.withdrawn",
  "contract.value_adjusted",
  "contract.end_date_revised",
  "site_log.created",
  "site_log.updated",
  "site_log.submitted",
  "site_log.draft_discarded",
  "site_log.correction_started",
  "site_log.corrected",
  "invoice.created",
  "invoice.updated",
  "invoice.submitted",
  "invoice.certified",
  "invoice.rejected",
  "invoice.draft_discarded",
  "payment.recorded",
  "payment.approved",
  "payment.rejected",
  "payment.cancelled",
  "payment.receipt_confirmed",
  "incident.reported",
  "incident.investigation_started",
  "incident.updated",
  "incident.people_updated",
  "incident.submitted_for_closure",
  "incident.returned",
  "incident.closed",
  "corrective_action.raised",
  "corrective_action.completed",
  "corrective_action.verified",
  "corrective_action.returned",
  "corrective_action.cancelled",
  "inspection.scheduled",
  "inspection.updated",
  "inspection.started",
  "inspection.finding_recorded",
  "inspection.finding_updated",
  "inspection.finding_removed",
  "inspection.completed",
  "inspection.cancelled",
] as const;

/** The invoice workflow's actions (Finance workspace). */
export const INVOICE_ACTIVITY_ACTIONS = [
  "invoice.created",
  "invoice.updated",
  "invoice.submitted",
  "invoice.certified",
  "invoice.rejected",
  "invoice.draft_discarded",
] as const;

/** The incident workflow's actions (HSE workspace). */
export const INCIDENT_ACTIVITY_ACTIONS = [
  "incident.reported",
  "incident.investigation_started",
  "incident.updated",
  "incident.people_updated",
  "incident.submitted_for_closure",
  "incident.returned",
  "incident.closed",
  "corrective_action.raised",
  "corrective_action.completed",
  "corrective_action.verified",
  "corrective_action.returned",
  "corrective_action.cancelled",
] as const;

/** The inspection workflow's actions (HSE workspace). */
export const INSPECTION_ACTIVITY_ACTIONS = [
  "inspection.scheduled",
  "inspection.updated",
  "inspection.started",
  "inspection.finding_recorded",
  "inspection.finding_updated",
  "inspection.finding_removed",
  "inspection.completed",
  "inspection.cancelled",
] as const;

/** The payment workflow's actions (Finance workspace). */
export const PAYMENT_ACTIVITY_ACTIONS = [
  "payment.recorded",
  "payment.approved",
  "payment.rejected",
  "payment.cancelled",
  "payment.receipt_confirmed",
] as const;

/** The daily site log's own actions (Project workspace). */
export const SITE_LOG_ACTIVITY_ACTIONS = [
  "site_log.created",
  "site_log.updated",
  "site_log.submitted",
  "site_log.draft_discarded",
  "site_log.correction_started",
  "site_log.corrected",
] as const;

/** The variation workflow's own actions (Project workspace). */
export const VARIATION_ACTIVITY_ACTIONS = [
  "variation.created",
  "variation.updated",
  "variation.submitted",
  "variation.review_started",
  "variation.information_requested",
  "variation.resubmitted",
  "variation.second_approval_requested",
  "variation.approved",
  "variation.rejected",
  "variation.withdrawn",
] as const;

export type ContractActivityAction = (typeof CONTRACT_ACTIVITY_ACTIONS)[number];

/**
 * Project workspace stage actions (`entityType: "contract_stage"`, the
 * stage's id). Recorded with `workspace: "project"`.
 */
export const STAGE_ACTIVITY_ACTIONS = [
  "stage.created",
  "stage.updated",
  "stage.status_changed",
  "stage.applicability_changed",
  "stage.completed",
] as const satisfies readonly ContractActivityAction[];

/**
 * Project workspace milestone actions (`entityType: "milestone"`, the
 * milestone's id; submission and decision ids are kept with the entry).
 * Recorded with `workspace: "project"`.
 */
export const MILESTONE_ACTIVITY_ACTIONS = [
  "milestone.created",
  "milestone.updated",
  "milestone.started",
  "milestone.submitted",
  "milestone.resubmitted",
  "milestone.evidence_attached",
  "milestone.approved",
  "milestone.partially_approved",
  "milestone.rejected",
  "milestone.outstanding_items_updated",
  "milestone.completed",
] as const satisfies readonly ContractActivityAction[];

/** Milestone actions that are the Client Project Manager's decision on a submission. */
export const MILESTONE_DECISION_ACTIONS = [
  "milestone.approved",
  "milestone.partially_approved",
  "milestone.rejected",
] as const satisfies readonly ContractActivityAction[];

/**
 * Optional filters of `GET /contract/activity`, sent as query parameters
 * beside `page` and `limit`. Each one narrows the caller's own company's
 * entries; none can widen them.
 *
 * `fromDate` and `toDate` are inclusive. Each is either an ISO 8601 instant
 * with a time zone (`2026-11-10T00:00:00+01:00`, `…Z`) or a calendar day
 * (`2026-11-10`), read as that UTC day: from its first millisecond, to its
 * last. An instant without a zone is rejected as ambiguous.
 */
export interface ContractActivityFilters {
  fromDate?: string;
  toDate?: string;
  /** An actor's company membership id, as `actorUserId` in the entries. */
  actorUserId?: string;
  action?: ContractActivityAction;
  /** One kind of record, such as `document`; usually with `entityId`. */
  entityType?: string;
  /** One record's history: its id, as `entityId` in the entries. */
  entityId?: string;
  /**
   * Entries of one workspace. Entries of a workspace the caller holds no role
   * in are never returned, with or without this filter.
   */
  workspace?: ContractActivityWorkspace;
  /** Text in the entry's summary or the acting member's name, in any case. */
  search?: string;
}

/**
 * One option of the actor filter, from `GET /contract/activity/actors`: a
 * member of the caller's company with activity on the contract.
 */
export interface ContractActivityActor {
  actorUserId: string;
  /** "First Last"; null when the member has no name. */
  actorName: string | null;
}
