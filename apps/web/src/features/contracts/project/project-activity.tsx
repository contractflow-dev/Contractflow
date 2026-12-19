"use client";

import {
  MILESTONE_ACTIVITY_ACTIONS,
  STAGE_ACTIVITY_ACTIONS,
  type ContractActivityItem,
} from "@contractflow/contracts-schema";
import { activityViewKey } from "../components/activity-filters";
import { activityLabel } from "../components/activity-labels";
import { ActivityLog } from "../components/activity-log";
import type { ActivityViewer } from "../components/activity-table";
import { contractWorkspaceHref } from "../contract-workspaces";
import { milestoneHref } from "./project-milestones";

const ACTIONS = [
  ...STAGE_ACTIVITY_ACTIONS.map((value) => ({
    value,
    label: activityLabel(value),
    group: "Stages",
  })),
  ...MILESTONE_ACTIVITY_ACTIONS.map((value) => ({
    value,
    label: activityLabel(value),
    group: "Milestones",
  })),
];

/** Where an entry's record is shown in the Project workspace, or null. */
export function projectActivityHref(
  contractId: string,
  entry: Pick<ContractActivityItem, "entityType" | "entityId">,
): string | null {
  if (entry.entityType === "milestone") {
    return milestoneHref(contractId, entry.entityId);
  }
  if (entry.entityType === "contract_stage") {
    return contractWorkspaceHref(contractId, "project", "stages");
  }
  return null;
}

/**
 * The Project workspace's own activity, newest first. The other side's
 * actions show in each milestone's submission and decision history.
 */
export function ProjectActivity({
  companyId,
  contractId,
  viewer,
}: {
  companyId: string;
  contractId: string;
  viewer?: ActivityViewer;
}) {
  return (
    <ActivityLog
      companyId={companyId}
      contractId={contractId}
      title="Project activity"
      description="Stage and milestone changes made by your company, newest first. Each milestone's history also shows the other side's submissions and decisions."
      tableLabel="Project activity"
      viewKey={`${activityViewKey(companyId, contractId)}:project`}
      viewer={viewer}
      actions={ACTIONS}
      workspace="project"
      link={(entry) => {
        const href = projectActivityHref(contractId, entry);
        return href
          ? {
              href,
              text:
                entry.entityType === "milestone"
                  ? "Open milestone"
                  : "Open stages",
            }
          : null;
      }}
      emptyDescription="Stage and milestone changes your company makes appear here."
    />
  );
}
