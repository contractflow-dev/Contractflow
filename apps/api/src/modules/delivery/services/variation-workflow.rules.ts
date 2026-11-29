import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  EContractVariationCategory,
  EContractVariationStatus,
  FINAL_VARIATION_STATUSES,
} from '@contractflow/contracts-schema';

/**
 * Pure rules of the variation workflow (Variation Decision Register D-01 to
 * D-10). No persistence: the service loads and locks the records, these
 * decide.
 */

const S = EContractVariationStatus;

/** Each workflow action and the statuses it may start from. */
export const VARIATION_TRANSITIONS = {
  /** Contractor: draft → submitted. */
  submit: { from: [S.DRAFT], to: S.SUBMITTED },
  /** Client Project Manager opens the review. */
  startReview: { from: [S.SUBMITTED, S.RESUBMITTED], to: S.UNDER_REVIEW },
  /** Client Project Manager: a workflow state, not a comment. */
  requestInformation: {
    from: [S.SUBMITTED, S.UNDER_REVIEW, S.RESUBMITTED],
    to: S.MORE_INFORMATION_REQUIRED,
  },
  /** Contractor answers the request. */
  resubmit: { from: [S.MORE_INFORMATION_REQUIRED], to: S.RESUBMITTED },
  /** Client Project Manager's decision. */
  initialDecision: {
    from: [S.SUBMITTED, S.UNDER_REVIEW, S.RESUBMITTED],
    to: null,
  },
  /** Client Company Administrator's decision. */
  secondDecision: { from: [S.PENDING_SECOND_APPROVAL], to: null },
  /** Contractor, any time before final approval. */
  withdraw: {
    from: [
      S.DRAFT,
      S.SUBMITTED,
      S.UNDER_REVIEW,
      S.MORE_INFORMATION_REQUIRED,
      S.RESUBMITTED,
      S.PENDING_SECOND_APPROVAL,
    ],
    to: S.WITHDRAWN,
  },
} as const satisfies Record<
  string,
  {
    from: readonly EContractVariationStatus[];
    to: EContractVariationStatus | null;
  }
>;

export type VariationAction = keyof typeof VARIATION_TRANSITIONS;

const ACTION_TEXT: Record<VariationAction, string> = {
  submit: 'submitted',
  startReview: 'opened for review',
  requestInformation: 'asked for more information',
  resubmit: 'resubmitted',
  initialDecision: 'decided by the Client Project Manager',
  secondDecision: 'given a second approval',
  withdraw: 'withdrawn',
};

/** Refuses an action the variation's status doesn't allow (409). */
export function assertVariationTransition(
  status: EContractVariationStatus,
  action: VariationAction,
): void {
  const allowed = VARIATION_TRANSITIONS[action].from as readonly string[];
  if (!allowed.includes(status)) {
    throw new ConflictException(
      `A ${spaced(status)} variation can’t be ${ACTION_TEXT[action]}.`,
    );
  }
}

/** A draft, or one the client asked for more information on (D-06). */
export function isVariationEditable(status: EContractVariationStatus): boolean {
  return status === S.DRAFT || status === S.MORE_INFORMATION_REQUIRED;
}

export function assertVariationEditable(
  status: EContractVariationStatus,
): void {
  if (!isVariationEditable(status)) {
    throw new ConflictException(
      (FINAL_VARIATION_STATUSES as readonly string[]).includes(status)
        ? `A ${spaced(status)} variation can’t be changed; raise a new variation that refers to it instead.`
        : `A ${spaced(status)} variation can’t be changed while the client reviews it.`,
    );
  }
}

/**
 * The category says what changes: scope changes neither value nor dates;
 * cost the value only; time the end date only; combined at least one. The
 * database checks the same rule.
 */
export function assertCategoryMatches(
  category: EContractVariationCategory,
  amountMinor: bigint,
  days: number,
): void {
  const money = amountMinor !== 0n;
  const time = days !== 0;
  const ok =
    category === EContractVariationCategory.SCOPE
      ? !money && !time
      : category === EContractVariationCategory.COST
        ? money && !time
        : category === EContractVariationCategory.TIME
          ? !money && time
          : money || time;
  if (!ok) {
    throw new BadRequestException(
      category === EContractVariationCategory.SCOPE
        ? 'A scope variation changes neither the contract value nor its end date; choose cost, time or combined.'
        : category === EContractVariationCategory.COST
          ? 'A cost variation changes the contract value only: enter an amount and no days.'
          : category === EContractVariationCategory.TIME
            ? 'A time variation changes the end date only: enter days and no amount.'
            : 'A combined variation changes the value, the end date or both: enter an amount or days.',
    );
  }
}

/** A reason that must be given: trimmed, not blank, at most 2,000 characters. */
export function requireReason(reason: string | null | undefined, what: string) {
  const text = reason?.trim() ?? '';
  if (!text) {
    throw new BadRequestException(`Give a reason for ${what}.`);
  }
  if (text.length > 2000) {
    throw new BadRequestException('A reason can be 2,000 characters at most.');
  }
  return text;
}

/** `VAR-001`, `VAR-012`, `VAR-1234`. */
export function variationReference(sequence: number): string {
  return `VAR-${String(sequence).padStart(3, '0')}`;
}

// --- Threshold (D-03) --------------------------------------------------------

export interface IVariationAmount {
  id: string;
  amountDeltaMinor: string;
}

/** The threshold as calculated, stored with the variation and its decisions. */
export interface IVariationThresholdSnapshot {
  originalValueMinor: string;
  thresholdMinor: string;
  approvedExposureMinor: string;
  pendingExposureMinor: string;
  proposalExposureMinor: string;
  cumulativeExposureMinor: string;
  requiresSecondApproval: boolean;
  approvedVariationIds: string[];
  pendingVariationIds: string[];
  computedAt: string;
  /** When it was calculated: on (re)submission, or at the first decision. */
  calculatedOn: 'submission' | 'resubmission' | 'initial_decision';
}

const abs = (value: bigint) => (value < 0n ? -value : value);

/**
 * Second approval is needed once the cumulative financial exposure reaches
 * 10% of the original contract value. Exposure uses absolute values, so an
 * increase and a decrease can't cancel each other out, and counts the
 * approved variations, the other submitted ones still open, and this
 * proposal, each once.
 */
export function calculateThreshold(input: {
  originalValueMinor: string;
  proposal: IVariationAmount;
  approved: readonly IVariationAmount[];
  pending: readonly IVariationAmount[];
  now: Date;
  calculatedOn: IVariationThresholdSnapshot['calculatedOn'];
}): IVariationThresholdSnapshot {
  const original = BigInt(input.originalValueMinor);
  const others = (rows: readonly IVariationAmount[]) =>
    rows.filter(({ id }) => id !== input.proposal.id);
  const approved = others(input.approved);
  const approvedIds = new Set(approved.map(({ id }) => id));
  const pending = others(input.pending).filter(
    ({ id }) => !approvedIds.has(id),
  );
  const sum = (rows: readonly IVariationAmount[]) =>
    rows.reduce((total, row) => total + abs(BigInt(row.amountDeltaMinor)), 0n);

  const approvedExposure = sum(approved);
  const pendingExposure = sum(pending);
  const proposalExposure = abs(BigInt(input.proposal.amountDeltaMinor));
  const cumulative = approvedExposure + pendingExposure + proposalExposure;
  // exposure >= 10% of original, in integers: exposure × 10 >= original.
  // A contract worth nothing has no threshold to reach with no exposure.
  const requires = cumulative > 0n && cumulative * 10n >= original;
  return {
    originalValueMinor: original.toString(),
    thresholdMinor: ceilDiv(original, 10n).toString(),
    approvedExposureMinor: approvedExposure.toString(),
    pendingExposureMinor: pendingExposure.toString(),
    proposalExposureMinor: proposalExposure.toString(),
    cumulativeExposureMinor: cumulative.toString(),
    requiresSecondApproval: requires,
    approvedVariationIds: approved.map(({ id }) => id),
    pendingVariationIds: pending.map(({ id }) => id),
    computedAt: input.now.toISOString(),
    calculatedOn: input.calculatedOn,
  };
}

function ceilDiv(value: bigint, divisor: bigint): bigint {
  return value <= 0n ? 0n : (value + divisor - 1n) / divisor;
}

// --- Contract value and end date (D-05) --------------------------------------

/** Original value plus every approved adjustment. */
export function currentContractValue(
  originalValueMinor: string,
  approvedAmounts: readonly string[],
): string {
  return approvedAmounts
    .reduce(
      (total, amount) => total + BigInt(amount),
      BigInt(originalValueMinor),
    )
    .toString();
}

/**
 * The original end date moved by the net approved days, as a calendar date
 * (contract dates carry no time of day). Null when the net is zero: the
 * contract ends on its original date.
 */
export function revisedEndDate(
  endDate: string,
  approvedDays: readonly number[],
): string | null {
  const net = approvedDays.reduce((total, days) => total + days, 0);
  if (net === 0) return null;
  return addCalendarDays(endDate, net);
}

/** `YYYY-MM-DD` plus days, in calendar arithmetic (UTC, no DST). */
export function addCalendarDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + days));
  return value.toISOString().slice(0, 10);
}

function spaced(status: string): string {
  return status.replace(/_/g, ' ');
}
