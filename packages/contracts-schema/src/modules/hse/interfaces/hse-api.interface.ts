import type {
  DateOnlyString,
  TimestampString,
} from "../../../common/interfaces/workspace-values.interface.js";
import type { MinorAmount } from "../../../common/money/minor-amount.js";
import type { EPartyType } from "../../contract/enums/contract.enum.js";
import type { ECurrencyCode } from "../../identity/enums/identity.enum.js";
import type {
  EHseActionStatus,
  EHseCorrectiveActionPriority,
  EHseIncidentPersonInvolvement,
  EHseIncidentStatus,
  EHseIncidentType,
  EHseInspectionResult,
  EHseInspectionRiskLevel,
  EHseInspectionStatus,
  EHseInspectionType,
  EHseOverallResult,
  EHseSeverity,
} from "../enums/hse.enum.js";

/**
 * `GET /contract/hse/incidents`: an incident on one of the contract's sites.
 * HSE roles on either side read every incident in full; the contract's site
 * staff (its Project roles) read them too, without the people involved.
 */
export interface HseIncident {
  id: string;
  contractId: string;
  contractSiteId: string;
  siteName: string;
  /** `INC-001`, unique on the contract. */
  referenceNumber: string;
  sequence: number;
  incidentType: EHseIncidentType;
  severity: EHseSeverity;
  status: EHseIncidentStatus;
  occurredAt: TimestampString;
  locationDetail: string;
  description: string;
  immediateActionTaken: string;
  rootCause: string | null;
  investigationSummary: string | null;
  lostTimeDays: number;
  estimatedCostMinor: MinorAmount | null;
  currencyCode: ECurrencyCode;
  isNotifiable: boolean;
  /** When and to which authority a notifiable incident was reported. */
  authorityNotifiedAt: TimestampString | null;
  authorityName: string | null;
  authorityReference: string | null;
  reportedAt: TimestampString;
  reportedById: string;
  reportedByPartyId: string;
  investigationStartedAt: TimestampString | null;
  investigatedById: string | null;
  submittedForClosureAt: TimestampString | null;
  closedAt: TimestampString | null;
  closedById: string | null;
  closureNote: string | null;
  /** Why the client last returned it to the investigation. */
  returnReason: string | null;
  /** Corrective actions not yet verified or cancelled. */
  openActionCount: number;
  createdAt: TimestampString;
  updatedAt: TimestampString;
}

/** A person involved in an incident. Shown to HSE roles only. */
export interface HseIncidentPerson {
  id: string;
  firstName: string;
  lastName: string;
  involvement: EHseIncidentPersonInvolvement;
  employerName: string | null;
  jobTitle: string | null;
  injuryDescription: string | null;
  bodyPartAffected: string | null;
  treatmentGiven: string | null;
  statement: string | null;
}

/** `GET /contract/hse/incidents/:id`. */
export interface HseIncidentDetail extends HseIncident {
  /** Null when the reader holds no HSE role. */
  people: HseIncidentPerson[] | null;
  actions: HseCorrectiveAction[];
}

/** `GET /contract/hse/summary`: the contract's HSE position. */
export interface HseSummary {
  openIncidents: number;
  awaitingClosure: number;
  /** Notifiable, not closed, and not yet reported to the authority. */
  notifiablePending: number;
  openActions: number;
  overdueActions: number;
  lostTimeDays: number;
  /** Visible inspections not yet completed or cancelled. */
  inspectionsScheduled: number;
  /** Still pending after their scheduled date. */
  inspectionsOverdue: number;
  /** Completed with an overall result of fail. */
  failedInspections: number;
}

/** `GET /contract/hse/sites`: the contract's open sites, to report against. */
export interface HseSite {
  id: string;
  name: string;
}

/** `GET /contract/hse/assignees`: who corrective actions can be given to. */
export interface HseAssignee {
  companyUserId: string;
  name: string;
}

/** `POST /contract/hse/incidents`: HSE roles and site staff. */
export interface ReportHseIncidentRequest {
  contractSiteId: string;
  incidentType: EHseIncidentType;
  severity: EHseSeverity;
  occurredAt: TimestampString;
  locationDetail: string;
  description: string;
  immediateActionTaken: string;
  isNotifiable?: boolean;
}

/** `PATCH /contract/hse/incidents/:id`: the contractor's HSE role, while investigating. */
export interface UpdateHseIncidentRequest {
  incidentType?: EHseIncidentType;
  severity?: EHseSeverity;
  locationDetail?: string;
  description?: string;
  immediateActionTaken?: string;
  rootCause?: string | null;
  investigationSummary?: string | null;
  lostTimeDays?: number;
  estimatedCostMinor?: MinorAmount | null;
  isNotifiable?: boolean;
  authorityNotifiedAt?: TimestampString | null;
  authorityName?: string | null;
  authorityReference?: string | null;
}

export interface HseIncidentPersonInput {
  firstName: string;
  lastName: string;
  involvement: EHseIncidentPersonInvolvement;
  employerName?: string | null;
  jobTitle?: string | null;
  injuryDescription?: string | null;
  bodyPartAffected?: string | null;
  treatmentGiven?: string | null;
  statement?: string | null;
}

/** `PUT /contract/hse/incidents/:id/people`: replaces the list. */
export interface SetHseIncidentPeopleRequest {
  people: HseIncidentPersonInput[];
}

export interface CloseHseIncidentRequest {
  note?: string | null;
}

export interface HseReasonRequest {
  reason: string;
}

export interface HseIncidentListQuery {
  status?: EHseIncidentStatus;
  severity?: EHseSeverity;
  contractSiteId?: string;
  /** Reference number. */
  search?: string;
}

/** `POST /contract/hse/incidents/:id/actions`: the contractor's HSE role. */
export interface RaiseHseCorrectiveActionRequest {
  description: string;
  priority: EHseCorrectiveActionPriority;
  dueDate: DateOnlyString;
  assignedToCompanyUserId: string;
}

export interface CompleteHseCorrectiveActionRequest {
  note: string;
}

export interface HseCorrectiveActionListQuery {
  status?: EHseActionStatus;
  overdue?: boolean;
}

/**
 * `GET /contract/hse/inspections`: an inspection of one of the contract's
 * sites. Either side's HSE roles schedule and carry out their own
 * inspections; the other side reads them once they are completed.
 */
export interface HseInspection {
  id: string;
  contractId: string;
  contractSiteId: string;
  siteName: string;
  /** `INS-001`, unique on the contract. */
  referenceNumber: string;
  sequence: number;
  /** The side that runs the inspection. */
  contractPartyId: string;
  partyType: EPartyType;
  /** The member accountable for it, also when an outside inspector did it. */
  inspectorCompanyUserId: string;
  inspectorName: string | null;
  inspectionType: EHseInspectionType;
  status: EHseInspectionStatus;
  scheduledDate: DateOnlyString;
  startedAt: TimestampString | null;
  /** When the inspection took place, recorded on completion. */
  conductedAt: TimestampString | null;
  /** Set when an outside inspector carried out the inspection. */
  externalInspectorFirstName: string | null;
  externalInspectorLastName: string | null;
  externalInspectorOrganization: string | null;
  overallResult: EHseOverallResult | null;
  /** 0 to 10000 (100.00%). */
  scoreBps: number | null;
  summary: string | null;
  completedAt: TimestampString | null;
  completedById: string | null;
  cancelledAt: TimestampString | null;
  cancellationReason: string | null;
  findingCount: number;
  nonCompliantCount: number;
  /** Corrective actions on its findings not yet verified or cancelled. */
  openActionCount: number;
  createdAt: TimestampString;
  updatedAt: TimestampString;
}

/** One checked item of an inspection. */
export interface HseInspectionFinding {
  id: string;
  itemNumber: number;
  category: string;
  description: string;
  result: EHseInspectionResult;
  riskLevel: EHseInspectionRiskLevel;
  recommendation: string | null;
  actions: HseCorrectiveAction[];
}

/** `GET /contract/hse/inspections/:id`. */
export interface HseInspectionDetail extends HseInspection {
  findings: HseInspectionFinding[];
}

/** `POST /contract/hse/inspections`: either side's HSE roles. */
export interface ScheduleHseInspectionRequest {
  contractSiteId: string;
  inspectionType: EHseInspectionType;
  scheduledDate: DateOnlyString;
  externalInspectorFirstName?: string | null;
  externalInspectorLastName?: string | null;
  externalInspectorOrganization?: string | null;
}

/** `PATCH /contract/hse/inspections/:id`: before it is completed. */
export interface UpdateHseInspectionRequest {
  contractSiteId?: string;
  inspectionType?: EHseInspectionType;
  scheduledDate?: DateOnlyString;
  externalInspectorFirstName?: string | null;
  externalInspectorLastName?: string | null;
  externalInspectorOrganization?: string | null;
}

/** `POST .../findings` and `PATCH .../findings/:id`, while in progress. */
export interface HseInspectionFindingInput {
  category: string;
  description: string;
  result: EHseInspectionResult;
  riskLevel: EHseInspectionRiskLevel;
  recommendation?: string | null;
}

/** `POST /contract/hse/inspections/:id/complete`. */
export interface CompleteHseInspectionRequest {
  conductedAt: TimestampString;
  overallResult: EHseOverallResult;
  scoreBps?: number | null;
  summary: string;
}

export interface HseInspectionListQuery {
  status?: EHseInspectionStatus;
  inspectionType?: EHseInspectionType;
  overallResult?: EHseOverallResult;
  contractSiteId?: string;
  /** Reference number. */
  search?: string;
}

/**
 * `GET /contract/hse/corrective-actions`: what an incident's investigation
 * or an inspection finding says must change, with who does it and by when.
 */
export interface HseCorrectiveAction {
  id: string;
  contractId: string;
  hseIncidentId: string | null;
  incidentReference: string | null;
  hseInspectionFindingId: string | null;
  hseInspectionId: string | null;
  inspectionReference: string | null;
  assignedToCompanyUserId: string;
  assigneeName: string | null;
  description: string;
  priority: EHseCorrectiveActionPriority;
  status: EHseActionStatus;
  dueDate: DateOnlyString;
  /** Open past its due date, in the contract's time zone. */
  isOverdue: boolean;
  createdById: string | null;
  completedAt: TimestampString | null;
  completionNote: string | null;
  verifiedAt: TimestampString | null;
  verifiedById: string | null;
  /** Why the client last sent it back. */
  returnReason: string | null;
  cancelledAt: TimestampString | null;
  cancellationReason: string | null;
  createdAt: TimestampString;
  updatedAt: TimestampString;
}
