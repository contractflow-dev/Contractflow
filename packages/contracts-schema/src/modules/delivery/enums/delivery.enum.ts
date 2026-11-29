/**
 * The stages of the standard oil and gas contract lifecycle, in order. A
 * contract created from the lifecycle template gets one stage of each;
 * custom stages and stages of older contracts have no code.
 */
export enum ELifecycleStageCode {
  CONTRACT_AWARD = "contract_award",
  MOBILISATION = "mobilisation",
  CONTRACT_EXECUTION = "contract_execution",
  PERFORMANCE_MONITORING = "performance_monitoring",
  CHANGE_MANAGEMENT = "change_management",
  INSPECTION_ACCEPTANCE = "inspection_acceptance",
  COMMERCIAL_RECONCILIATION = "commercial_reconciliation",
  CONTRACT_CLOSEOUT = "contract_closeout",
  POST_CONTRACT_OBLIGATIONS = "post_contract_obligations",
}

/** What a stage history entry records. */
export enum EStageHistoryEvent {
  INITIALISED = "initialised",
  STATUS_CHANGED = "status_changed",
  APPLICABILITY_CHANGED = "applicability_changed",
  WEIGHT_CHANGED = "weight_changed",
  DATES_CHANGED = "dates_changed",
}

export enum EStatus {
  PLANNED = "planned",
  ACTIVE = "active",
  IN_PROGRESS = "in_progress",
  PENDING_APPROVAL = "pending_approval",
  COMPLETED = "completed",
  DELAYED = "delayed",
  CANCELLED = "cancelled",
  /** Paused by the Client Project Manager; resumes to in progress. */
  ON_HOLD = "on_hold",
}
/** The original variation types; kept for older rows, no longer set. */
export enum EContractVariationType {
  SCOPE_CHANGE = "scope_change",
  TIME_EXTENSION = "time_extension",
  COST_ADJUSTMENT = "cost_adjustment",
  PRICE_REVISON = "price_revision",
  SCHEDULE_CHANGE = "schedule_change",
  DESIGN_CHANGE = "design_change",
  TECHNICAL_CHANGE = "technical_change",
  PROCUREMENT_CHANGE = "procurement_change",
  MATERIAL_CHANGE = "material_change",
  REGULATORY_CHANGE = "regulatory_change",
  OTHER = "other",
}

/**
 * A variation's place in its workflow. The Contractor Project Lead drafts,
 * submits, answers requests for information and may withdraw before final
 * approval; the Client Project Manager reviews and decides first; a variation
 * at or above the 10% threshold also needs the client Company
 * Administrator's second approval. Approved, rejected and withdrawn are final.
 */
export enum EContractVariationStatus {
  DRAFT = "draft",
  SUBMITTED = "submitted",
  UNDER_REVIEW = "under_review",
  MORE_INFORMATION_REQUIRED = "more_information_required",
  RESUBMITTED = "resubmitted",
  PENDING_SECOND_APPROVAL = "pending_second_approval",
  APPROVED = "approved",
  REJECTED = "rejected",
  WITHDRAWN = "withdrawn",
}

/** Final variation statuses: the record can no longer change. */
export const FINAL_VARIATION_STATUSES: readonly EContractVariationStatus[] = [
  EContractVariationStatus.APPROVED,
  EContractVariationStatus.REJECTED,
  EContractVariationStatus.WITHDRAWN,
];

/**
 * Submitted and not yet final: the variations a reviewer still has to act
 * on, which count as pending exposure towards the second-approval threshold.
 */
export const OPEN_VARIATION_STATUSES: readonly EContractVariationStatus[] = [
  EContractVariationStatus.SUBMITTED,
  EContractVariationStatus.UNDER_REVIEW,
  EContractVariationStatus.MORE_INFORMATION_REQUIRED,
  EContractVariationStatus.RESUBMITTED,
  EContractVariationStatus.PENDING_SECOND_APPROVAL,
];

/**
 * What a variation changes. Scope changes neither value nor dates; cost
 * changes the value only; time changes the end date only; combined changes
 * at least one of them.
 */
export enum EContractVariationCategory {
  SCOPE = "scope",
  COST = "cost",
  TIME = "time",
  COMBINED = "combined",
}

/** The two client decisions a variation can need. */
export enum EVariationApprovalStep {
  /** The Client Project Manager's decision. */
  INITIAL = "initial",
  /** The client Company Administrator's, at or above the threshold. */
  SECOND = "second",
}

export enum EVariationDecision {
  APPROVED = "approved",
  REJECTED = "rejected",
}

/** Every event recorded in a variation's history. */
export enum EVariationHistoryAction {
  CREATED = "created",
  UPDATED = "updated",
  SUBMITTED = "submitted",
  REVIEW_STARTED = "review_started",
  INFORMATION_REQUESTED = "information_requested",
  RESUBMITTED = "resubmitted",
  INITIAL_APPROVED = "initial_approved",
  SECOND_APPROVAL_REQUIRED = "second_approval_required",
  SECOND_APPROVED = "second_approved",
  APPROVED = "approved",
  REJECTED = "rejected",
  WITHDRAWN = "withdrawn",
  CONTRACT_VALUE_ADJUSTED = "contract_value_adjusted",
  END_DATE_REVISED = "end_date_revised",
}
export enum EMilestoneStatus {
  PLANNED = "planned",
  ACTIVE = "active",
  IN_PROGRESS = "in_progress",
  PENDING_APPROVAL = "pending_approval",
  APPROVED = "approved",
  COMPLETED = "completed",
  DELAYED = "delayed",
  AT_RISK = "at_risk",
  ON_HOLD = "on_hold",
  CANCELLED = "cancelled",
  /** Some work accepted; the outstanding items are open for resubmission. */
  PARTIALLY_APPROVED = "partially_approved",
  /** The latest submission was rejected; the contractor resubmits. */
  REJECTED = "rejected",
}

/** How a milestone submission relates to what came before it. */
export enum EMilestoneSubmissionType {
  /** The first submission of the whole milestone. */
  INITIAL = "initial",
  /** The whole milestone again, after its submission was rejected. */
  RESUBMISSION = "resubmission",
  /** Only the open outstanding items left by a partial approval. */
  OUTSTANDING_WORK = "outstanding_work",
}

/** The Client Project Manager's decision on one submission. */
export enum EMilestoneDecisionType {
  APPROVED = "approved",
  PARTIALLY_APPROVED = "partially_approved",
  REJECTED = "rejected",
}

/** An outstanding work item: open until a decision accepts it. */
export enum EMilestoneOutstandingItemStatus {
  OUTSTANDING = "outstanding",
  ACCEPTED = "accepted",
}
