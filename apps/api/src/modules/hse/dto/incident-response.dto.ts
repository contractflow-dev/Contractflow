import type {
  HseCorrectiveAction as HseCorrectiveActionResponse,
  HseIncident as HseIncidentResponse,
  HseIncidentPerson as HseIncidentPersonResponse,
} from '@contractflow/contracts-schema';
import {
  toDateOnly,
  toIntegerString,
  toNullableText,
  toNullableTimestamp,
  toTimestamp,
} from '../../../common/dto/response-values';
import type { HseCorrectiveAction } from '../entities/hse-corrective-action.entity';
import type { HseIncidentPerson } from '../entities/hse-incident-person.entity';
import type { HseIncident } from '../entities/hse-incident.entity';

export function toHseIncidentResponse(
  incident: HseIncident,
  extra: { siteName: string; openActionCount: number },
): HseIncidentResponse {
  return {
    id: incident.id,
    contractId: incident.contractId,
    contractSiteId: incident.contractSiteId,
    siteName: extra.siteName,
    referenceNumber: incident.referenceNumber,
    sequence: incident.sequence,
    incidentType: incident.incidentType,
    severity: incident.severity,
    status: incident.status,
    occurredAt: toTimestamp(incident.occurredAt),
    locationDetail: incident.locationDetail,
    description: incident.description,
    immediateActionTaken: incident.immediateActionTaken,
    rootCause: toNullableText(incident.rootCause),
    investigationSummary: toNullableText(incident.investigationSummary),
    lostTimeDays: incident.lostTimeDays,
    estimatedCostMinor:
      incident.estimatedCostMinor === null
        ? null
        : toIntegerString(incident.estimatedCostMinor),
    currencyCode: incident.currencyCode,
    isNotifiable: incident.isNotifiable,
    authorityNotifiedAt: toNullableTimestamp(incident.authorityNotifiedAt),
    authorityName: toNullableText(incident.authorityName),
    authorityReference: toNullableText(incident.authorityReference),
    reportedAt: toTimestamp(incident.reportedAt),
    reportedById: incident.reportedById,
    reportedByPartyId: incident.reportedByPartyId,
    investigationStartedAt: toNullableTimestamp(
      incident.investigationStartedAt,
    ),
    investigatedById: toNullableText(incident.investigatedById),
    submittedForClosureAt: toNullableTimestamp(incident.submittedForClosureAt),
    closedAt: toNullableTimestamp(incident.closedAt),
    closedById: toNullableText(incident.closedById),
    closureNote: toNullableText(incident.closureNote),
    returnReason: toNullableText(incident.returnReason),
    openActionCount: extra.openActionCount,
    createdAt: toTimestamp(incident.createdAt),
    updatedAt: toTimestamp(incident.updatedAt),
  };
}

/** Personal and medical details: callers return these to HSE roles only. */
export function toHseIncidentPerson(
  person: HseIncidentPerson,
): HseIncidentPersonResponse {
  return {
    id: person.id,
    firstName: person.firstName,
    lastName: person.lastName,
    involvement: person.involvement,
    employerName: toNullableText(person.employerName),
    jobTitle: toNullableText(person.jobTitle),
    injuryDescription: toNullableText(person.injuryDescription),
    bodyPartAffected: toNullableText(person.bodyPartAffected),
    treatmentGiven: toNullableText(person.treatmentGiven),
    statement: toNullableText(person.statement),
  };
}

export function toHseCorrectiveActionResponse(
  action: HseCorrectiveAction,
  extra: {
    assigneeName: string | null;
    incidentReference: string | null;
    inspectionId: string | null;
    inspectionReference: string | null;
    isOverdue: boolean;
  },
): HseCorrectiveActionResponse {
  return {
    id: action.id,
    contractId: action.contractId,
    hseIncidentId: toNullableText(action.hseIncidentId),
    incidentReference: extra.incidentReference,
    hseInspectionFindingId: toNullableText(action.hseInspectionFindingId),
    hseInspectionId: extra.inspectionId,
    inspectionReference: extra.inspectionReference,
    assignedToCompanyUserId: action.assignedToCompanyUserId,
    assigneeName: extra.assigneeName,
    description: action.description,
    priority: action.priority,
    status: action.status,
    dueDate: toDateOnly(action.dueDate),
    isOverdue: extra.isOverdue,
    createdById: toNullableText(action.createdById),
    completedAt: toNullableTimestamp(action.completedAt),
    completionNote: toNullableText(action.completionNote),
    verifiedAt: toNullableTimestamp(action.verifiedAt),
    verifiedById: toNullableText(action.verifiedById),
    returnReason: toNullableText(action.returnReason),
    cancelledAt: toNullableTimestamp(action.cancelledAt),
    cancellationReason: toNullableText(action.cancellationReason),
    createdAt: toTimestamp(action.createdAt),
    updatedAt: toTimestamp(action.updatedAt),
  };
}
