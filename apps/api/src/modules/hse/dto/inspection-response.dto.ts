import type {
  EPartyType,
  HseCorrectiveAction as HseCorrectiveActionResponse,
  HseInspection as HseInspectionResponse,
  HseInspectionFinding as HseInspectionFindingResponse,
} from '@contractflow/contracts-schema';
import {
  toDateOnly,
  toNullableText,
  toNullableTimestamp,
  toTimestamp,
} from '../../../common/dto/response-values';
import type { HseInspectionFinding } from '../entities/hse-inspection-finding.entity';
import type { HseInspection } from '../entities/hse-inspection.entity';

export function toHseInspectionResponse(
  inspection: HseInspection,
  extra: {
    siteName: string;
    inspectorName: string | null;
    partyType: EPartyType;
    findingCount: number;
    nonCompliantCount: number;
    openActionCount: number;
  },
): HseInspectionResponse {
  return {
    id: inspection.id,
    contractId: inspection.contractId,
    contractSiteId: inspection.contractSiteId,
    siteName: extra.siteName,
    referenceNumber: inspection.referenceNumber,
    sequence: inspection.sequence,
    contractPartyId: inspection.contractPartyId,
    partyType: extra.partyType,
    inspectorCompanyUserId: inspection.inspectorCompanyUserId,
    inspectorName: extra.inspectorName,
    inspectionType: inspection.inspectionType,
    status: inspection.status,
    scheduledDate: toDateOnly(inspection.scheduledDate),
    startedAt: toNullableTimestamp(inspection.startedAt),
    conductedAt: toNullableTimestamp(inspection.conductedAt),
    externalInspectorFirstName: toNullableText(
      inspection.externalInspectorFirstName,
    ),
    externalInspectorLastName: toNullableText(
      inspection.externalInspectorLastName,
    ),
    externalInspectorOrganization: toNullableText(
      inspection.externalInspectorOrganization,
    ),
    overallResult: inspection.overallResult ?? null,
    scoreBps: inspection.scoreBps ?? null,
    summary: toNullableText(inspection.summary),
    completedAt: toNullableTimestamp(inspection.completedAt),
    completedById: toNullableText(inspection.completedById),
    cancelledAt: toNullableTimestamp(inspection.cancelledAt),
    cancellationReason: toNullableText(inspection.cancellationReason),
    findingCount: extra.findingCount,
    nonCompliantCount: extra.nonCompliantCount,
    openActionCount: extra.openActionCount,
    createdAt: toTimestamp(inspection.createdAt),
    updatedAt: toTimestamp(inspection.updatedAt),
  };
}

export function toHseInspectionFinding(
  finding: HseInspectionFinding,
  actions: HseCorrectiveActionResponse[],
): HseInspectionFindingResponse {
  return {
    id: finding.id,
    itemNumber: finding.itemNumber,
    category: finding.category,
    description: finding.description,
    result: finding.result,
    riskLevel: finding.riskLevel,
    recommendation: toNullableText(finding.recommendation),
    actions,
  };
}
