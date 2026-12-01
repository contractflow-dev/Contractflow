import {
  EHseActionStatus,
  EHseInspectionResult,
  EHseInspectionRiskLevel,
  EHseInspectionStatus,
  EHseInspectionType,
  EHseOverallResult,
  EPartyType,
  type Contract,
} from "@contractflow/contracts-schema";
import type { StatusTone } from "@/components/status-badge/status-badge";
import type { HseCorrectiveAction } from "@/services/incidentsApi";
import type {
  HseInspection,
  HseInspectionFindingInput,
  ScheduleHseInspectionRequest,
} from "@/services/inspectionsApi";
import { contractWorkspaceHref } from "../contract-workspaces";
import {
  incidentSides,
  localDateTimeToIso,
  type IncidentPermissions,
} from "./incident-rules";

export function inspectionHref(contractId: string, inspectionId: string) {
  return `${contractWorkspaceHref(contractId, "hse", "inspections")}/${inspectionId}`;
}

export const INSPECTION_STATUS: Record<
  EHseInspectionStatus,
  { label: string; tone: StatusTone }
> = {
  [EHseInspectionStatus.PENDING]: { label: "Scheduled", tone: "neutral" },
  [EHseInspectionStatus.IN_PROGRESS]: { label: "In progress", tone: "info" },
  [EHseInspectionStatus.COMPLETED]: { label: "Completed", tone: "success" },
  [EHseInspectionStatus.CANCELLED]: { label: "Cancelled", tone: "inactive" },
};

export const INSPECTION_TYPE: Record<EHseInspectionType, string> = {
  [EHseInspectionType.SAFETY]: "Safety",
  [EHseInspectionType.ENVIRONMENTAL]: "Environmental",
  [EHseInspectionType.HEALTH]: "Health",
  [EHseInspectionType.OTHER]: "Other",
};

export const OVERALL_RESULT: Record<
  EHseOverallResult,
  { label: string; tone: StatusTone }
> = {
  [EHseOverallResult.PASS]: { label: "Pass", tone: "success" },
  [EHseOverallResult.FAIL]: { label: "Fail", tone: "danger" },
  [EHseOverallResult.INCONCLUSIVE]: { label: "Inconclusive", tone: "warning" },
};

export const FINDING_RESULT: Record<
  EHseInspectionResult,
  { label: string; tone: StatusTone }
> = {
  [EHseInspectionResult.COMPLIANT]: { label: "Compliant", tone: "success" },
  [EHseInspectionResult.NON_COMPLIANT]: {
    label: "Non-compliant",
    tone: "danger",
  },
  [EHseInspectionResult.NOT_APPLICABLE]: {
    label: "Not applicable",
    tone: "neutral",
  },
};

export const RISK_LEVEL: Record<EHseInspectionRiskLevel, string> = {
  [EHseInspectionRiskLevel.HIGH]: "High risk",
  [EHseInspectionRiskLevel.MEDIUM]: "Medium risk",
  [EHseInspectionRiskLevel.LOW]: "Low risk",
};

/** Which side ran it, in the contract's words. */
export function inspectionSide(
  inspection: Pick<HseInspection, "partyType">,
  contract: Pick<Contract, "parentContractId">,
): string {
  const sides = incidentSides(contract);
  const side =
    inspection.partyType === EPartyType.AWARDED
      ? sides.contractor
      : sides.client;
  return side.charAt(0).toUpperCase() + side.slice(1);
}

/** "72.5%" from 7250 basis points. */
export function formatScore(scoreBps: number | null): string | null {
  if (scoreBps === null) return null;
  return `${Number((scoreBps / 100).toFixed(2))}%`;
}

/** An outside inspector's name and organisation, or null. */
export function externalInspectorName(
  inspection: Pick<
    HseInspection,
    | "externalInspectorFirstName"
    | "externalInspectorLastName"
    | "externalInspectorOrganization"
  >,
): string | null {
  if (!inspection.externalInspectorFirstName) return null;
  const name =
    `${inspection.externalInspectorFirstName} ${inspection.externalInspectorLastName ?? ""}`.trim();
  return inspection.externalInspectorOrganization
    ? `${name}, ${inspection.externalInspectorOrganization}`
    : name;
}

/** The inspection page's buttons. The API decides each again. */
export function inspectionButtons(
  inspection: Pick<HseInspection, "status" | "partyType">,
  permissions: IncidentPermissions,
) {
  const own =
    permissions.canRunInspections &&
    inspection.partyType === permissions.partyType;
  const s = inspection.status;
  const open =
    s === EHseInspectionStatus.PENDING ||
    s === EHseInspectionStatus.IN_PROGRESS;
  return {
    own,
    edit: own && open,
    start: own && s === EHseInspectionStatus.PENDING,
    record: own && s === EHseInspectionStatus.IN_PROGRESS,
    complete: own && s === EHseInspectionStatus.IN_PROGRESS,
    cancel: own && open,
    raise:
      own &&
      (s === EHseInspectionStatus.IN_PROGRESS ||
        s === EHseInspectionStatus.COMPLETED),
  };
}

/** A finding's corrective action's buttons. */
export function inspectionActionButtons(
  action: Pick<HseCorrectiveAction, "status">,
  inspection: Pick<HseInspection, "status" | "partyType">,
  permissions: IncidentPermissions,
) {
  const { own } = inspectionButtons(inspection, permissions);
  const live = inspection.status !== EHseInspectionStatus.CANCELLED;
  return {
    complete:
      live &&
      permissions.canInvestigate &&
      action.status === EHseActionStatus.OPEN,
    cancel: live && own && action.status === EHseActionStatus.OPEN,
    verify:
      live &&
      permissions.canClose &&
      action.status === EHseActionStatus.COMPLETED,
  };
}

export interface ScheduleValues {
  contractSiteId: string;
  inspectionType: EHseInspectionType;
  scheduledDate: string;
  external: boolean;
  externalInspectorFirstName: string;
  externalInspectorLastName: string;
  externalInspectorOrganization: string;
}

/** The schedule's request, or the errors to show. */
export function toScheduleRequest(
  values: ScheduleValues,
):
  | { request: ScheduleHseInspectionRequest; errors?: undefined }
  | { errors: Record<string, string>; request?: undefined } {
  const errors: Record<string, string> = {};
  if (!values.contractSiteId) errors.contractSiteId = "Choose the site.";
  if (!values.scheduledDate) errors.scheduledDate = "Choose a date.";
  const first = values.externalInspectorFirstName.trim();
  const last = values.externalInspectorLastName.trim();
  const organization = values.externalInspectorOrganization.trim();
  if (values.external) {
    if (!first) errors.externalInspectorFirstName = "Enter their first name.";
    if (!last) errors.externalInspectorLastName = "Enter their last name.";
  }
  if (Object.keys(errors).length) return { errors };
  return {
    request: {
      contractSiteId: values.contractSiteId,
      inspectionType: values.inspectionType,
      scheduledDate: values.scheduledDate,
      externalInspectorFirstName: values.external ? first : null,
      externalInspectorLastName: values.external ? last : null,
      externalInspectorOrganization:
        values.external && organization ? organization : null,
    },
  };
}

export interface FindingValues {
  category: string;
  description: string;
  result: EHseInspectionResult;
  riskLevel: EHseInspectionRiskLevel;
  recommendation: string;
}

/** The finding's request, or the errors to show. */
export function toFindingRequest(
  values: FindingValues,
):
  | { request: HseInspectionFindingInput; errors?: undefined }
  | { errors: Record<string, string>; request?: undefined } {
  const errors: Record<string, string> = {};
  if (!values.category.trim()) errors.category = "Name what was checked.";
  if (!values.description.trim())
    errors.description = "Describe what was found.";
  if (Object.keys(errors).length) return { errors };
  return {
    request: {
      category: values.category.trim(),
      description: values.description.trim(),
      result: values.result,
      riskLevel: values.riskLevel,
      recommendation: values.recommendation.trim() || null,
    },
  };
}

export interface CompletionValues {
  conductedAt: string;
  overallResult: EHseOverallResult;
  score: string;
  summary: string;
}

/** The completion's request, or the errors to show. */
export function toCompletionRequest(
  values: CompletionValues,
  now = new Date(),
) {
  const errors: Record<string, string> = {};
  const conductedAt = localDateTimeToIso(values.conductedAt);
  if (!conductedAt) errors.conductedAt = "Enter when it took place.";
  else if (new Date(conductedAt).getTime() > now.getTime() + 60_000)
    errors.conductedAt = "It can't have taken place in the future.";
  let scoreBps: number | null = null;
  if (values.score.trim()) {
    const percent = Number(values.score.trim().replace("%", ""));
    if (!Number.isFinite(percent) || percent < 0 || percent > 100)
      errors.score = "Enter a score from 0 to 100.";
    else scoreBps = Math.round(percent * 100);
  }
  if (!values.summary.trim()) errors.summary = "Summarise the inspection.";
  if (Object.keys(errors).length) return { errors };
  return {
    request: {
      conductedAt: conductedAt!,
      overallResult: values.overallResult,
      scoreBps,
      summary: values.summary.trim(),
    },
  };
}
