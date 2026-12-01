import type {
  DateOnlyString,
  TimestampString,
} from "../../../common/interfaces/workspace-values.interface.js";
import type { MinorAmount } from "../../../common/money/minor-amount.js";
import type { ECurrencyCode } from "../../identity/enums/identity.enum.js";
import type {
  EHseActionStatus,
  EHseCorrectiveActionPriority,
  EHseIncidentPersonInvolvement,
  EHseIncidentStatus,
  EHseIncidentType,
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

/** `GET /contract/hse/inspections`, HSE workspace. */
export interface HseInspection {
  id: string;
  contractId: string;
  contractSiteId: string;
  /** The inspecting member, when the inspector is on a party team. */
  inspectorCompanyUserId: string | null;
  referenceNumber: string;
  inspectionType: EHseInspectionType;
  status: EHseInspectionStatus;
  scheduledDate: DateOnlyString;
  conductedAt: TimestampString | null;
  /** Set when an outside inspector carried out the inspection. */
  externalInspectorFirstName: string | null;
  externalInspectorLastName: string | null;
  externalInspectorOrganization: string | null;
  overallResult: EHseOverallResult | null;
  scoreBps: number | null;
  summary: string | null;
  createdAt: TimestampString;
  updatedAt: TimestampString;
}

/**
 * `GET /contract/hse/corrective-actions`: what an incident's investigation
 * says must change, with who does it and by when.
 */
export interface HseCorrectiveAction {
  id: string;
  contractId: string;
  hseIncidentId: string | null;
  incidentReference: string | null;
  hseInspectionFindingId: string | null;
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
