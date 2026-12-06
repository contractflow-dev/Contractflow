import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  EHseActionStatus,
  EHseInspectionResult,
  EHseInspectionRiskLevel,
  EHseInspectionStatus,
} from '@contractflow/contracts-schema';

/** `INS-001`, unique on the contract. */
export function inspectionReference(sequence: number): string {
  return `INS-${String(sequence).padStart(3, '0')}`;
}

/** Scheduling and its details change until the inspection is completed or cancelled. */
export function assertEditable(status: EHseInspectionStatus): void {
  if (
    status === EHseInspectionStatus.COMPLETED ||
    status === EHseInspectionStatus.CANCELLED
  ) {
    throw new ConflictException(`A ${status} inspection can’t change.`);
  }
}

/** Findings are recorded while the inspection is in progress. */
export function assertRecording(status: EHseInspectionStatus): void {
  if (status === EHseInspectionStatus.PENDING) {
    throw new ConflictException('Start the inspection first.');
  }
  if (status !== EHseInspectionStatus.IN_PROGRESS) {
    throw new ConflictException(`A ${status} inspection can’t change.`);
  }
}

/**
 * An outside inspector is named in full, or not at all; an organisation
 * goes with a name.
 */
export function externalInspector(values: {
  externalInspectorFirstName: string | null;
  externalInspectorLastName: string | null;
  externalInspectorOrganization: string | null;
}) {
  const first = values.externalInspectorFirstName?.trim() || null;
  const last = values.externalInspectorLastName?.trim() || null;
  const organization = values.externalInspectorOrganization?.trim() || null;
  if (Boolean(first) !== Boolean(last)) {
    throw new BadRequestException(
      'Give the outside inspector’s first and last name.',
    );
  }
  if (organization && !first) {
    throw new BadRequestException(
      'Name the outside inspector as well as their organisation.',
    );
  }
  return {
    externalInspectorFirstName: first,
    externalInspectorLastName: last,
    externalInspectorOrganization: organization,
  };
}

interface FindingState {
  id: string;
  itemNumber: number;
  result: EHseInspectionResult;
  riskLevel: EHseInspectionRiskLevel;
}

interface ActionState {
  hseInspectionFindingId: string | null;
  status: EHseActionStatus;
}

/** A finding that needs a corrective action before the inspection completes. */
export function needsAction(finding: Omit<FindingState, 'id' | 'itemNumber'>) {
  return (
    finding.result === EHseInspectionResult.NON_COMPLIANT &&
    finding.riskLevel === EHseInspectionRiskLevel.HIGH
  );
}

/**
 * Completing needs at least one finding, and every high-risk non-compliant
 * finding to have a corrective action that isn't cancelled.
 */
export function assertCompletable(
  status: EHseInspectionStatus,
  findings: FindingState[],
  actions: ActionState[],
): void {
  assertRecording(status);
  if (!findings.length) {
    throw new ConflictException(
      'Record at least one finding before completing the inspection.',
    );
  }
  const missing = findings.filter(
    (finding) =>
      needsAction(finding) &&
      !actions.some(
        (action) =>
          action.hseInspectionFindingId === finding.id &&
          action.status !== EHseActionStatus.CANCELLED,
      ),
  );
  if (missing.length) {
    throw new ConflictException(
      `Raise a corrective action for each high-risk non-compliant finding first: item ${missing
        .map(({ itemNumber }) => itemNumber)
        .join(', ')}.`,
    );
  }
}

/** When it took place: a real time, not in the future. */
export function assertConductedAt(conductedAt: Date, now: Date): void {
  if (Number.isNaN(conductedAt.getTime())) {
    throw new BadRequestException('Give when the inspection took place.');
  }
  if (conductedAt.getTime() > now.getTime() + 60_000) {
    throw new BadRequestException(
      'An inspection can’t have taken place in the future.',
    );
  }
}
