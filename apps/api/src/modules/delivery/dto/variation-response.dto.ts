import type {
  ContractVariation as ContractVariationResponse,
  ContractVariationApproval as ContractVariationApprovalResponse,
  ContractVariationEvidence as ContractVariationEvidenceResponse,
  ContractVariationHistoryEntry,
  ContractVariationThreshold,
  EContractVariationStatus,
  EVariationHistoryAction,
} from '@contractflow/contracts-schema';
import {
  toDateOnly,
  toIntegerString,
  toNullableText,
  toNullableTimestamp,
  toTimestamp,
} from '../../../common/dto/response-values';
import type {
  ContractVariationApproval,
  ContractVariationHistory,
  ContractVariationImpact,
} from '../entities/contract-variation-records.entity';
import type { ContractVariation } from '../entities/contract-variation.entity';
import type { IVariationEvidenceRecord } from '../repositories/contract-variation-records.repositories';
import type { IVariationThresholdSnapshot } from '../services/variation-workflow.rules';

export function toContractVariationResponse(
  variation: ContractVariation,
  impacts: readonly ContractVariationImpact[],
): ContractVariationResponse {
  const own = impacts.filter(({ variationId }) => variationId === variation.id);
  return {
    id: variation.id,
    contractId: variation.contractId,
    raisedByPartyId: variation.raisedByPartyId,
    referenceNumber: variation.referenceNumber,
    sequence: variation.sequence,
    title: variation.title,
    description: variation.description,
    justification: variation.justification,
    category: variation.category,
    status: variation.status,
    amountDeltaMinor: toIntegerString(variation.amountDeltaMinor),
    currencyCode: variation.currencyCode,
    timeAdjustmentDays: variation.timeAdjustmentDays,
    scopeImpact: toNullableText(variation.scopeImpact),
    scheduleImpact: toNullableText(variation.scheduleImpact),
    originalValueMinor: toIntegerString(variation.originalValueMinor),
    originalEndDate: toDateOnly(variation.originalEndDate),
    supersedesVariationId: variation.supersedesVariationId ?? null,
    affectedStageIds: own.flatMap(({ contractStageId }) =>
      contractStageId ? [contractStageId] : [],
    ),
    affectedMilestoneIds: own.flatMap(({ milestoneId }) =>
      milestoneId ? [milestoneId] : [],
    ),
    requiresSecondApproval: variation.requiresSecondApproval ?? null,
    createdById: variation.createdById,
    submittedAt: toNullableTimestamp(variation.submittedAt),
    submittedById: toNullableText(variation.submittedById),
    decidedAt: toNullableTimestamp(variation.decidedAt),
    decidedById: toNullableText(variation.decidedById),
    decisionReason: toNullableText(variation.decisionReason),
    createdAt: toTimestamp(variation.createdAt),
    updatedAt: toTimestamp(variation.updatedAt),
  };
}

export function toVariationEvidenceResponse(
  record: IVariationEvidenceRecord,
): ContractVariationEvidenceResponse {
  return {
    id: record.id,
    documentId: record.documentId,
    documentVersionId: record.documentVersionId,
    caption: record.caption ?? null,
    title: record.title,
    fileName: record.fileName,
    versionNumber: record.versionNumber,
  };
}

export function toVariationApprovalResponse(
  approval: ContractVariationApproval,
): ContractVariationApprovalResponse {
  return {
    id: approval.id,
    step: approval.step,
    decision: approval.decision,
    decidedById: approval.decidedById,
    decidedAt: toTimestamp(approval.decidedAt),
    reason: approval.reason,
  };
}

export function toVariationThresholdResponse(
  snapshot: IVariationThresholdSnapshot | null,
): ContractVariationThreshold | null {
  if (!snapshot) return null;
  return {
    originalValueMinor: snapshot.originalValueMinor,
    thresholdMinor: snapshot.thresholdMinor,
    approvedExposureMinor: snapshot.approvedExposureMinor,
    pendingExposureMinor: snapshot.pendingExposureMinor,
    proposalExposureMinor: snapshot.proposalExposureMinor,
    cumulativeExposureMinor: snapshot.cumulativeExposureMinor,
    requiresSecondApproval: snapshot.requiresSecondApproval,
    approvedVariationIds: snapshot.approvedVariationIds,
    pendingVariationIds: snapshot.pendingVariationIds,
    computedAt: snapshot.computedAt,
  };
}

export function toVariationHistoryResponse(
  entry: ContractVariationHistory,
): ContractVariationHistoryEntry {
  return {
    id: entry.id,
    action: entry.action as EVariationHistoryAction,
    fromStatus: (entry.fromStatus as EContractVariationStatus | null) ?? null,
    toStatus: (entry.toStatus as EContractVariationStatus | null) ?? null,
    actorCompanyUserId: entry.actorCompanyUserId,
    actorCompanyId: entry.actorCompanyId,
    actorRole: entry.actorRole,
    reason: entry.reason ?? null,
    before: entry.before ?? null,
    after: entry.after ?? null,
    occurredAt: toTimestamp(entry.occurredAt),
  };
}
