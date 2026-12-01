import type { HseInspection as HseInspectionResponse } from '@contractflow/contracts-schema';
import {
  toDateOnly,
  toNullable,
  toNullableText,
  toNullableTimestamp,
  toTimestamp,
} from '../../../common/dto/response-values';
import type { HseInspection } from '../entities/hse-inspection.entity';

export function toHseInspectionResponse(
  inspection: HseInspection,
): HseInspectionResponse {
  return {
    id: inspection.id,
    contractId: inspection.contractId,
    contractSiteId: inspection.contractSiteId,
    inspectorCompanyUserId: toNullableText(inspection.inspectorCompanyUserId),
    referenceNumber: inspection.referenceNumber,
    inspectionType: inspection.inspectionType,
    status: inspection.status,
    scheduledDate: toDateOnly(inspection.scheduledDate),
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
    overallResult: toNullable(inspection.overallResult),
    scoreBps: toNullable(inspection.scoreBps),
    summary: toNullableText(inspection.summary),
    createdAt: toTimestamp(inspection.createdAt),
    updatedAt: toTimestamp(inspection.updatedAt),
  };
}
