import type { AssignableContractWorkspace } from "@contractflow/contracts-schema";
import {
  RiUserStarLine,
  RiShieldCheckLine,
  RiWallet3Line,
  type RemixiconComponentType,
} from "@remixicon/react";
import type { ContractSection } from "./contract-sections";

/**
 * The Project, HSE and Finance workspaces of a contract. Entering one needs
 * an explicit contract role in it (the API decides; see
 * `GET /contract/workspaces/:workspace`). Company Administrator rights alone
 * never open a workspace.
 */
export const CONTRACT_WORKSPACES: Array<{
  id: AssignableContractWorkspace;
  label: string;
  /** Its icon wherever the workspace is named (see WorkspaceIcon). */
  icon: RemixiconComponentType;
  /** A line for its card on the contract's overview. */
  summary: string;
  /** What the workspace is for, from the user stories. */
  purpose: string;
  /** Existing contract sections that hold this workspace's current records. */
  sections: ContractSection[];
  /** What the workspace will hold, not built yet. Shown as planned. */
  planned: string[];
}> = [
  {
    id: "project",
    label: "Project",
    // A manager: the workspace is the project manager's.
    icon: RiUserStarLine,
    summary: "Stages, milestones, variations and daily logs.",
    purpose:
      "Delivery of the contract: its stages, milestones, variations and the contractor's daily site logs, shared between the client's project team and the contractor's.",
    sections: ["overview", "sites", "documents", "activity", "history"],
    planned: [],
  },
  {
    id: "hse",
    label: "HSE",
    icon: RiShieldCheckLine,
    summary: "Incidents, inspections and corrective actions.",
    purpose:
      "Health, safety and environment on the contract: incidents, inspections, corrective actions and compliance records.",
    sections: ["documents", "activity", "history"],
    planned: ["Compliance records and their expiry"],
  },
  {
    id: "finance",
    label: "Finance",
    icon: RiWallet3Line,
    summary: "Invoices, certification and payments.",
    purpose:
      "The money side of the contract: the contractor's invoices for approved payment milestones, their certification by the client, and the payments that settle them.",
    sections: ["documents", "activity", "history"],
    planned: [],
  },
];

/**
 * A workspace's screens. Stages, milestones, variations, daily logs, reviews
 * and activity belong to the Project workspace; invoices and payments to
 * Finance; incidents to HSE and, for the site staff who report them, to
 * Project; corrective actions to HSE.
 */
export type ContractWorkspaceView =
  | "overview"
  | "team"
  | "stages"
  | "milestones"
  | "variations"
  | "daily-logs"
  | "reviews"
  | "activity"
  | "invoices"
  | "payments"
  | "incidents"
  | "inspections"
  | "corrective-actions";

export const PROJECT_WORKSPACE_VIEWS: readonly ContractWorkspaceView[] = [
  "stages",
  "milestones",
  "variations",
  "daily-logs",
  "incidents",
  "reviews",
  "activity",
];

export function workspaceMeta(workspace: AssignableContractWorkspace) {
  return CONTRACT_WORKSPACES.find(({ id }) => id === workspace)!;
}

/** The workspace named by a URL segment, or null for anything else. */
export function parseContractWorkspace(
  segment: string,
): AssignableContractWorkspace | null {
  return CONTRACT_WORKSPACES.find(({ id }) => id === segment)?.id ?? null;
}

export function contractWorkspaceHref(
  contractId: string,
  workspace: AssignableContractWorkspace,
  view: ContractWorkspaceView = "overview",
): string {
  const base = `/dashboards/contracts/${encodeURIComponent(contractId)}/workspaces/${workspace}`;
  return view === "overview" ? base : `${base}/${view}`;
}
