"use client";

import { useGetContractWorkspaceAccessQuery } from "@/services/contractApi";
import { contractSectionHref } from "../contract-sections";
import { ACTION_FILTER_GROUPS, activityViewKey } from "./activity-filters";
import {
  activityDestination,
  activityLabel,
  sectionLabel,
  type ActivitySectionAccess,
} from "./activity-labels";
import { ActivityLog } from "./activity-log";
import type { ActivityViewer } from "./activity-table";

const ACTIONS = ACTION_FILTER_GROUPS.flatMap((group) =>
  group.actions.map((action) => ({
    value: action,
    label: activityLabel(action),
    group: group.label,
  })),
);

/**
 * The contract's activity, in every workspace the viewer holds a role in.
 * The status history, a section of its own, stays the record of status
 * changes.
 */
export function ContractActivity({
  companyId,
  contractId,
  viewer,
  sectionAccess,
}: {
  companyId: string;
  contractId: string;
  viewer?: ActivityViewer;
  /** Which restricted sections the viewer can open, as for their tabs. */
  sectionAccess?: ActivitySectionAccess;
}) {
  // Already loaded for the sidebar. The API never returns entries of the
  // other workspaces, so they aren't offered as filters.
  const access = useGetContractWorkspaceAccessQuery({ companyId, contractId });
  const workspaces = (access.currentData?.workspaces ?? [])
    .filter(({ hasAccess }) => hasAccess)
    .map(({ workspace }) => workspace);

  return (
    <ActivityLog
      companyId={companyId}
      contractId={contractId}
      title="Activity"
      description={
        <>
          What members of {viewer?.companyName ?? "your company"} have done on
          this contract, newest first. Other companies&apos; actions aren&apos;t
          shown here.
        </>
      }
      tableLabel="Contract activity"
      viewKey={activityViewKey(companyId, contractId)}
      viewer={viewer}
      actions={ACTIONS}
      workspaces={workspaces}
      link={(entry) => {
        const section = activityDestination(entry.action, sectionAccess);
        return section
          ? {
              href: contractSectionHref(contractId, section, entry.target),
              text: `Open ${sectionLabel(section)}`,
            }
          : null;
      }}
      emptyDescription="Changes your company makes to this contract, such as roles, sites, invitations and documents, will appear here."
    />
  );
}
