import {
  EContractStatus,
  EContractVariationCategory,
  EContractVariationStatus,
  EVariationHistoryAction,
} from "@contractflow/contracts-schema";
import type { StatusTone } from "@/components/status-badge/status-badge";
import type { ContractVariation } from "@/services/variationsApi";
import type { ProjectPermissions } from "./project-rules";

/**
 * The variation workflow's rules as the web app shows them. The API checks
 * every one again and its answer is shown when it refuses; these only decide
 * which controls appear.
 */

const S = EContractVariationStatus;

export const VARIATION_STATUS: Record<
  EContractVariationStatus,
  { label: string; tone: StatusTone }
> = {
  [S.DRAFT]: { label: "Draft", tone: "neutral" },
  [S.SUBMITTED]: { label: "Submitted", tone: "info" },
  [S.UNDER_REVIEW]: { label: "Under review", tone: "info" },
  [S.MORE_INFORMATION_REQUIRED]: {
    label: "More information required",
    tone: "warning",
  },
  [S.RESUBMITTED]: { label: "Resubmitted", tone: "info" },
  [S.PENDING_SECOND_APPROVAL]: {
    label: "Awaiting second approval",
    tone: "warning",
  },
  [S.APPROVED]: { label: "Approved", tone: "success" },
  [S.REJECTED]: { label: "Rejected", tone: "danger" },
  [S.WITHDRAWN]: { label: "Withdrawn", tone: "inactive" },
};

export const VARIATION_CATEGORY: Record<
  EContractVariationCategory,
  { label: string; description: string }
> = {
  [EContractVariationCategory.SCOPE]: {
    label: "Scope",
    description: "Changes what is delivered, not the value or the end date.",
  },
  [EContractVariationCategory.COST]: {
    label: "Cost",
    description: "Changes the contract value only.",
  },
  [EContractVariationCategory.TIME]: {
    label: "Time",
    description: "Changes the end date only.",
  },
  [EContractVariationCategory.COMBINED]: {
    label: "Combined",
    description: "Changes the value, the end date or both.",
  },
};

/** Which money and time fields a category asks for. */
export function categoryFields(category: EContractVariationCategory): {
  amount: boolean;
  days: boolean;
} {
  switch (category) {
    case EContractVariationCategory.SCOPE:
      return { amount: false, days: false };
    case EContractVariationCategory.COST:
      return { amount: true, days: false };
    case EContractVariationCategory.TIME:
      return { amount: false, days: true };
    default:
      return { amount: true, days: true };
  }
}

/** Who acts next, in words. */
export function nextStep(variation: ContractVariation): string {
  switch (variation.status) {
    case S.DRAFT:
      return "Contractor to submit";
    case S.SUBMITTED:
    case S.RESUBMITTED:
    case S.UNDER_REVIEW:
      return variation.requiresSecondApproval
        ? "Client review, then second approval"
        : "Client review";
    case S.MORE_INFORMATION_REQUIRED:
      return "Contractor to answer";
    case S.PENDING_SECOND_APPROVAL:
      return "Company Administrator’s second approval";
    default:
      return "Decided";
  }
}

/** What the viewer may do with a variation. */
export interface VariationActions {
  edit: boolean;
  submit: boolean;
  resubmit: boolean;
  withdraw: boolean;
  startReview: boolean;
  requestInformation: boolean;
  decide: boolean;
}

export function variationActions(
  variation: ContractVariation,
  permissions: Pick<ProjectPermissions, "isPlanner" | "isSubmitter">,
  contractStatus: EContractStatus,
): VariationActions {
  const active = contractStatus === EContractStatus.ACTIVE;
  const lead = permissions.isSubmitter;
  const manager = permissions.isPlanner && active;
  const reviewable = [S.SUBMITTED, S.UNDER_REVIEW, S.RESUBMITTED].includes(
    variation.status,
  );
  return {
    edit:
      lead &&
      active &&
      (variation.status === S.DRAFT ||
        variation.status === S.MORE_INFORMATION_REQUIRED),
    submit: lead && active && variation.status === S.DRAFT,
    resubmit:
      lead && active && variation.status === S.MORE_INFORMATION_REQUIRED,
    withdraw:
      lead && ![S.APPROVED, S.REJECTED, S.WITHDRAWN].includes(variation.status),
    startReview:
      manager &&
      (variation.status === S.SUBMITTED || variation.status === S.RESUBMITTED),
    requestInformation: manager && reviewable,
    decide: manager && reviewable,
  };
}

/** Raising a variation: the Contractor Project Lead, on an active contract. */
export function canRaiseVariation(
  permissions: Pick<ProjectPermissions, "isSubmitter">,
  contractStatus: EContractStatus,
): boolean {
  return permissions.isSubmitter && contractStatus === EContractStatus.ACTIVE;
}

/** History actions in words. */
export const VARIATION_HISTORY_LABEL: Record<EVariationHistoryAction, string> =
  {
    [EVariationHistoryAction.CREATED]: "Drafted",
    [EVariationHistoryAction.UPDATED]: "Changed",
    [EVariationHistoryAction.SUBMITTED]: "Submitted",
    [EVariationHistoryAction.REVIEW_STARTED]: "Review started",
    [EVariationHistoryAction.INFORMATION_REQUESTED]:
      "More information requested",
    [EVariationHistoryAction.RESUBMITTED]: "Answered and resubmitted",
    [EVariationHistoryAction.INITIAL_APPROVED]:
      "Approved by the Client Project Manager",
    [EVariationHistoryAction.SECOND_APPROVAL_REQUIRED]:
      "Second approval required",
    [EVariationHistoryAction.SECOND_APPROVED]:
      "Approved by the Company Administrator",
    [EVariationHistoryAction.APPROVED]: "Approved",
    [EVariationHistoryAction.REJECTED]: "Rejected",
    [EVariationHistoryAction.WITHDRAWN]: "Withdrawn",
    [EVariationHistoryAction.CONTRACT_VALUE_ADJUSTED]: "Contract value changed",
    [EVariationHistoryAction.END_DATE_REVISED]: "Revised end date changed",
  };

/** Days as words: "+30 days", "−10 days", "No change". */
export function formatDays(days: number): string {
  if (days === 0) return "No change";
  const sign = days > 0 ? "+" : "−";
  const n = Math.abs(days);
  return `${sign}${n} day${n === 1 ? "" : "s"}`;
}
