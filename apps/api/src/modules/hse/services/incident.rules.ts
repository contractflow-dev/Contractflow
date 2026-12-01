import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  EClientContractRole,
  EContractorContractRole,
  EHseActionStatus,
  EHseIncidentStatus,
  type ContractRole,
} from '@contractflow/contracts-schema';

/** HSE roles, on either side; the side comes from the party. */
export const HSE_ROLES: readonly ContractRole[] = [
  EClientContractRole.HSE_OFFICER,
  EClientContractRole.HSE_MANAGER,
];

/** Who may report: HSE roles and the contract's site staff (Project roles). */
export const REPORTER_ROLES: readonly ContractRole[] = [
  ...HSE_ROLES,
  EContractorContractRole.CONTRACTOR_PROJECT_LEAD,
  EContractorContractRole.CONTRACTOR_SITE_SUPERVISOR,
  EClientContractRole.CLIENT_PROJECT_MANAGER,
  EClientContractRole.CLIENT_SITE_ENGINEER,
];

/** `INC-001`, unique on the contract. */
export function incidentReference(sequence: number): string {
  return `INC-${String(sequence).padStart(3, '0')}`;
}

/** An incident is reported after it happens, never in the future. */
export function assertOccurredAt(occurredAt: Date, now: Date): void {
  if (Number.isNaN(occurredAt.getTime())) {
    throw new BadRequestException('Give the date and time it happened.');
  }
  if (occurredAt.getTime() > now.getTime() + 60_000) {
    throw new BadRequestException(
      'An incident can’t have happened in the future.',
    );
  }
}

/** The contractor works on it while reported or under investigation. */
export function assertInvestigable(status: EHseIncidentStatus): void {
  if (
    status !== EHseIncidentStatus.REPORTED &&
    status !== EHseIncidentStatus.UNDER_INVESTIGATION
  ) {
    throw new ConflictException(
      status === EHseIncidentStatus.CLOSED
        ? 'A closed incident can’t change.'
        : 'This incident is waiting for the client to close it; it changes only if they return it.',
    );
  }
}

interface ActionState {
  status: EHseActionStatus;
}

interface IncidentState {
  status: EHseIncidentStatus;
  rootCause: string | null;
  investigationSummary: string | null;
  isNotifiable: boolean;
  authorityNotifiedAt: Date | null;
}

/**
 * Submitting for closure: the root cause and the investigation summary are
 * recorded, and no corrective action is still open.
 */
export function assertSubmittable(
  incident: IncidentState,
  actions: readonly ActionState[],
): void {
  if (incident.status !== EHseIncidentStatus.UNDER_INVESTIGATION) {
    throw new ConflictException(
      'Only an incident under investigation can be submitted for closure.',
    );
  }
  if (!incident.rootCause?.trim() || !incident.investigationSummary?.trim()) {
    throw new BadRequestException(
      'Record the root cause and the investigation summary before submitting the incident for closure.',
    );
  }
  if (actions.some(({ status }) => status === EHseActionStatus.OPEN)) {
    throw new ConflictException(
      'Complete or cancel every corrective action before submitting the incident for closure.',
    );
  }
}

/**
 * Closing: every corrective action is verified or cancelled, and a
 * notifiable incident's report to the authority is recorded.
 */
export function assertClosable(
  incident: IncidentState,
  actions: readonly ActionState[],
): void {
  if (incident.status !== EHseIncidentStatus.AWAITING_CLOSURE) {
    throw new ConflictException(
      'Only an incident submitted for closure can be closed.',
    );
  }
  if (
    actions.some(
      ({ status }) =>
        status !== EHseActionStatus.VERIFIED &&
        status !== EHseActionStatus.CANCELLED,
    )
  ) {
    throw new ConflictException(
      'Verify every completed corrective action, or return it, before closing the incident.',
    );
  }
  if (incident.isNotifiable && !incident.authorityNotifiedAt) {
    throw new ConflictException(
      'This incident is notifiable: its report to the authority must be recorded before it can be closed.',
    );
  }
}

/** An open action past its due date, judged in the contract's time zone. */
export function isActionOverdue(
  action: { status: EHseActionStatus; dueDate: string },
  today: string,
): boolean {
  return action.status === EHseActionStatus.OPEN && action.dueDate < today;
}

/** A reason that must be given: trimmed, not blank, at most 2,000 characters. */
export function requireText(value: string | null | undefined, what: string) {
  const text = value?.trim() ?? '';
  if (!text) throw new BadRequestException(`Give ${what}.`);
  if (text.length > 2000) {
    throw new BadRequestException(
      `${what[0].toUpperCase()}${what.slice(1)} can be 2,000 characters at most.`,
    );
  }
  return text;
}
