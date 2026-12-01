export enum EHseCorrectiveActionPriority {
  LOW = "low",
  MEDIUM = "medium",
  HIGH = "high",
}
/**
 * A corrective action's place in its life: the contractor's HSE role raises
 * it (open) and marks it done (completed); the client's HSE Manager verifies
 * it or sends it back (open again). An open action raised in error can be
 * cancelled with a reason.
 */
export enum EHseActionStatus {
  OPEN = "open",
  COMPLETED = "completed",
  VERIFIED = "verified",
  CANCELLED = "cancelled",
}
export enum EHseIncidentPersonInvolvement {
  VICTIM = "victim",
  INJURED_PERSON = "injured_person",
  WITNESS = "witness",
  REPORTER = "reporter",
  SUPERVISOR = "supervisor",
  FIRST_AIDER = "first_aider",
  EMERGENCY_RESPONDER = "emergency_responder",
  INVESTIGATOR = "investigator",
  CONTRACTOR = "contractor",
  VISITOR = "visitor",
  OTHER = "other",
}
export enum EHseIncidentType {
  ACCIDENT = "accident",
  NEAR_MISS = "near_miss",
  HAZARD = "hazard",
  ENVIRONMENTAL = "environmental",
  SECURITY = "security",
  OTHER = "other",
}
export enum EHseSeverity {
  CRITICAL = "critical",
  MAJOR = "major",
  MINOR = "minor",
  NEGLIGIBLE = "negligible",
}
/**
 * An incident's place in its life: reported by HSE or site staff, then
 * investigated by the contractor's HSE role, who submits it for closure; the
 * client's HSE Manager closes it or returns it to the investigation.
 */
export enum EHseIncidentStatus {
  REPORTED = "reported",
  UNDER_INVESTIGATION = "under_investigation",
  AWAITING_CLOSURE = "awaiting_closure",
  CLOSED = "closed",
}

/** Incidents still to be dealt with. */
export const OPEN_INCIDENT_STATUSES: readonly EHseIncidentStatus[] = [
  EHseIncidentStatus.REPORTED,
  EHseIncidentStatus.UNDER_INVESTIGATION,
  EHseIncidentStatus.AWAITING_CLOSURE,
];
export enum EHseInspectionResult {
  COMPLIANT = "compliant",
  NON_COMPLIANT = "non_compliant",
  NOT_APPLICABLE = "not_applicable",
}
export enum EHseInspectionRiskLevel {
  LOW = "low",
  MEDIUM = "medium",
  HIGH = "high",
}
export enum EHseInspectionType {
  SAFETY = "safety",
  ENVIRONMENTAL = "environmental",
  HEALTH = "health",
  OTHER = "other",
}
export enum EHseInspectionStatus {
  PENDING = "pending",
  IN_PROGRESS = "in_progress",
  COMPLETED = "completed",
  CANCELLED = "cancelled",
}
export enum EHseOverallResult {
  PASS = "pass",
  FAIL = "fail",
  INCONCLUSIVE = "inconclusive",
}
