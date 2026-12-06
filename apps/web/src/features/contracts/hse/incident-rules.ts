import {
  EClientContractRole,
  EContractStatus,
  EContractorContractRole,
  EHseActionStatus,
  EHseCorrectiveActionPriority,
  EHseIncidentPersonInvolvement,
  EHseIncidentStatus,
  EHseIncidentType,
  EHseSeverity,
  EPartyType,
  type Contract,
} from "@contractflow/contracts-schema";
import type { AssignableContractWorkspace } from "@contractflow/contracts-schema";
import type { StatusTone } from "@/components/status-badge/status-badge";
import type { HseCorrectiveAction, HseIncident } from "@/services/incidentsApi";

const HSE_ROLES: readonly string[] = [
  EClientContractRole.HSE_OFFICER,
  EClientContractRole.HSE_MANAGER,
];
const SITE_ROLES: readonly string[] = [
  EContractorContractRole.CONTRACTOR_PROJECT_LEAD,
  EContractorContractRole.CONTRACTOR_SITE_SUPERVISOR,
  EClientContractRole.CLIENT_PROJECT_MANAGER,
  EClientContractRole.CLIENT_SITE_ENGINEER,
];
const LIVE: readonly EContractStatus[] = [
  EContractStatus.ACTIVE,
  EContractStatus.SUSPENDED,
  EContractStatus.DEFECTS_LIABILITY,
];

export interface IncidentPermissions {
  /** Reads incidents in full, people involved included. */
  isHse: boolean;
  /** HSE roles and the contract's site staff. */
  canReport: boolean;
  /** The contractor's HSE Officer or Manager. */
  canInvestigate: boolean;
  /** The client's HSE Manager: verifies actions and closes incidents. */
  canClose: boolean;
  /** Either side's HSE roles schedule and carry out their own inspections. */
  canRunInspections: boolean;
  /** The viewer's side of the contract. */
  partyType: EPartyType;
  statusNotice: string | null;
}

export function incidentPermissions({
  roles,
  partyType,
  contractStatus,
  archived,
}: {
  /** The viewer's roles in the workspace they're in. */
  roles: readonly string[];
  partyType: EPartyType | `${EPartyType}`;
  contractStatus: EContractStatus | `${EContractStatus}`;
  archived: boolean;
}): IncidentPermissions {
  const hse = roles.some((role) => HSE_ROLES.includes(role));
  const site = roles.some((role) => SITE_ROLES.includes(role));
  const live = !archived && LIVE.includes(contractStatus as EContractStatus);
  return {
    isHse: hse,
    canReport: live && (hse || site),
    canInvestigate: live && hse && partyType === EPartyType.AWARDED,
    canClose:
      live &&
      partyType === EPartyType.AWARDING &&
      roles.includes(EClientContractRole.HSE_MANAGER),
    canRunInspections: live && hse,
    partyType: partyType as EPartyType,
    statusNotice: archived
      ? "This contract is archived: its incidents can be read but not changed."
      : live
        ? null
        : contractStatus === EContractStatus.DRAFT
          ? "This contract is still a draft: incidents are recorded once it is active."
          : "This contract is completed: its incidents can be read but not changed.",
  };
}

/** What every incident screen needs. */
export interface IncidentContext {
  companyId: string;
  contractId: string;
  contract: Contract;
  /** The workspace the viewer is in: HSE, or Project for site staff. */
  workspace: Extract<AssignableContractWorkspace, "hse" | "project">;
  permissions: IncidentPermissions;
  viewerMembershipId?: string;
}

/** What each side is called: a subcontract's client is the main contractor. */
export function incidentSides(contract: Pick<Contract, "parentContractId">) {
  return contract.parentContractId
    ? { contractor: "subcontractor", client: "main contractor" }
    : { contractor: "contractor", client: "client" };
}

export const INCIDENT_STATUS: Record<
  EHseIncidentStatus,
  { label: string; tone: StatusTone }
> = {
  [EHseIncidentStatus.REPORTED]: { label: "Reported", tone: "warning" },
  [EHseIncidentStatus.UNDER_INVESTIGATION]: {
    label: "Under investigation",
    tone: "info",
  },
  [EHseIncidentStatus.AWAITING_CLOSURE]: {
    label: "Awaiting closure",
    tone: "warning",
  },
  [EHseIncidentStatus.CLOSED]: { label: "Closed", tone: "success" },
};

export const SEVERITY: Record<
  EHseSeverity,
  { label: string; tone: StatusTone }
> = {
  [EHseSeverity.CRITICAL]: { label: "Critical", tone: "danger" },
  [EHseSeverity.MAJOR]: { label: "Major", tone: "danger" },
  [EHseSeverity.MINOR]: { label: "Minor", tone: "warning" },
  [EHseSeverity.NEGLIGIBLE]: { label: "Negligible", tone: "neutral" },
};

export const INCIDENT_TYPE: Record<EHseIncidentType, string> = {
  [EHseIncidentType.ACCIDENT]: "Accident",
  [EHseIncidentType.NEAR_MISS]: "Near miss",
  [EHseIncidentType.HAZARD]: "Hazard",
  [EHseIncidentType.ENVIRONMENTAL]: "Environmental",
  [EHseIncidentType.SECURITY]: "Security",
  [EHseIncidentType.OTHER]: "Other",
};

export const ACTION_STATUS: Record<
  EHseActionStatus,
  { label: string; tone: StatusTone }
> = {
  [EHseActionStatus.OPEN]: { label: "Open", tone: "warning" },
  [EHseActionStatus.COMPLETED]: {
    label: "Awaiting verification",
    tone: "info",
  },
  [EHseActionStatus.VERIFIED]: { label: "Verified", tone: "success" },
  [EHseActionStatus.CANCELLED]: { label: "Cancelled", tone: "inactive" },
};

export const PRIORITY: Record<EHseCorrectiveActionPriority, string> = {
  [EHseCorrectiveActionPriority.HIGH]: "High",
  [EHseCorrectiveActionPriority.MEDIUM]: "Medium",
  [EHseCorrectiveActionPriority.LOW]: "Low",
};

export const INVOLVEMENT: Record<EHseIncidentPersonInvolvement, string> = {
  [EHseIncidentPersonInvolvement.VICTIM]: "Victim",
  [EHseIncidentPersonInvolvement.INJURED_PERSON]: "Injured person",
  [EHseIncidentPersonInvolvement.WITNESS]: "Witness",
  [EHseIncidentPersonInvolvement.REPORTER]: "Reporter",
  [EHseIncidentPersonInvolvement.SUPERVISOR]: "Supervisor",
  [EHseIncidentPersonInvolvement.FIRST_AIDER]: "First aider",
  [EHseIncidentPersonInvolvement.EMERGENCY_RESPONDER]: "Emergency responder",
  [EHseIncidentPersonInvolvement.INVESTIGATOR]: "Investigator",
  [EHseIncidentPersonInvolvement.CONTRACTOR]: "Contractor",
  [EHseIncidentPersonInvolvement.VISITOR]: "Visitor",
  [EHseIncidentPersonInvolvement.OTHER]: "Other",
};

/** Who acts next, in words. */
export function incidentNextStep(
  incident: Pick<
    HseIncident,
    "status" | "isNotifiable" | "authorityNotifiedAt"
  >,
  sides: { contractor: string; client: string },
): string {
  switch (incident.status) {
    case EHseIncidentStatus.REPORTED:
      return `The ${sides.contractor}'s HSE team starts the investigation`;
    case EHseIncidentStatus.UNDER_INVESTIGATION:
      return `The ${sides.contractor}'s HSE team investigates and submits it for closure`;
    case EHseIncidentStatus.AWAITING_CLOSURE:
      return incident.isNotifiable && !incident.authorityNotifiedAt
        ? "The authority's notification must be recorded before closing"
        : `The ${sides.client}'s HSE Manager closes it`;
    default:
      return "Nothing: it is closed";
  }
}

/** The incident page's buttons. The API decides each again. */
export function incidentActions(
  incident: Pick<HseIncident, "status">,
  permissions: IncidentPermissions,
) {
  const s = incident.status;
  return {
    investigate:
      permissions.canInvestigate && s === EHseIncidentStatus.REPORTED,
    edit:
      permissions.canInvestigate &&
      s === EHseIncidentStatus.UNDER_INVESTIGATION,
    submit:
      permissions.canInvestigate &&
      s === EHseIncidentStatus.UNDER_INVESTIGATION,
    decide: permissions.canClose && s === EHseIncidentStatus.AWAITING_CLOSURE,
  };
}

/** A corrective action's buttons. */
export function correctiveActionButtons(
  action: Pick<HseCorrectiveAction, "status">,
  incident: Pick<HseIncident, "status">,
  permissions: IncidentPermissions,
) {
  const investigating =
    incident.status === EHseIncidentStatus.UNDER_INVESTIGATION;
  const open = incident.status !== EHseIncidentStatus.CLOSED;
  return {
    complete:
      permissions.canInvestigate &&
      investigating &&
      action.status === EHseActionStatus.OPEN,
    cancel:
      permissions.canInvestigate &&
      investigating &&
      action.status === EHseActionStatus.OPEN,
    verify:
      permissions.canClose &&
      open &&
      action.status === EHseActionStatus.COMPLETED,
  };
}

/** A local date-time value ("2027-01-10T14:30") as an ISO instant. */
export function localDateTimeToIso(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** An ISO instant as a local date-time input value. */
export function isoToLocalDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
