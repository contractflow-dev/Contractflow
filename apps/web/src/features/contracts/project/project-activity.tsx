"use client";

import Link from "next/link";
import { useState } from "react";
import { RiArrowRightLine } from "@remixicon/react";
import {
  MILESTONE_ACTIVITY_ACTIONS,
  STAGE_ACTIVITY_ACTIONS,
  type ContractActivityAction,
  type ContractActivityItem,
} from "@contractflow/contracts-schema";
import { DataList, ListItem } from "@/components/data-table/data-list";
import { DataTableEmpty } from "@/components/data-table/data-table";
import { DataTableFilters } from "@/components/data-table/data-table-filters";
import { DataTableToolbar } from "@/components/data-table/data-table-toolbar";
import { ListCard } from "@/components/data-table/list-card";
import { useKeepPageInRange, usePagination } from "@/hooks/use-pagination";
import { useUserTimeZone } from "@/hooks/use-user-time-zone";
import { getApiErrorMessage } from "@/lib/apiError";
import { formatDateTime } from "@/lib/format";
import { useGetContractActivityQuery } from "@/services/contractApi";
import { activityActor, activityLabel } from "../components/contract-activity";
import { contractWorkspaceHref } from "../contract-workspaces";
import { milestoneHref } from "./project-milestones";

/** Actions that carry a reason, and what that reason is. */
export function activityReasonLabel(action: string): string {
  if (action === "stage.updated" || action === "milestone.updated") {
    // A planning change records a reason only when it overrode the dates.
    return "Date override reason";
  }
  if (action === "milestone.rejected") return "Rejection reason";
  if (action === "milestone.partially_approved")
    return "Partial approval reason";
  return "Reason";
}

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
 * The Project workspace's own activity: stage and milestone changes, newest
 * first. The API returns only what members of the viewer's company did, and
 * only in workspaces the viewer holds a role in; the other side's actions
 * show in each milestone's submission and decision history.
 */
export function ProjectActivity({
  companyId,
  contractId,
  viewer,
}: {
  companyId: string;
  contractId: string;
  viewer?: { membershipId: string; companyName: string };
}) {
  const timeZone = useUserTimeZone();
  const pagination = usePagination(10);
  const [action, setAction] = useState<ContractActivityAction | "">("");
  const activity = useGetContractActivityQuery({
    companyId,
    contractId,
    page: pagination.page,
    limit: pagination.limit,
    workspace: "project",
    action: action || undefined,
  });
  useKeepPageInRange(activity.currentData?.meta, pagination.setPage);
  const data = activity.currentData;

  return (
    <ListCard
      title="Project activity"
      description="Stage and milestone changes made by your company, newest first. Each milestone's history also shows the other side's submissions and decisions."
    >
      <DataTableToolbar>
        <DataTableFilters
          label="activity"
          fields={[
            {
              kind: "select",
              id: "action",
              label: "Action",
              value: action,
              options: [
                { value: "", label: "All actions" },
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
              ],
            },
          ]}
          onApply={(next) => {
            setAction(next.action as ContractActivityAction | "");
            pagination.resetPage();
          }}
        />
      </DataTableToolbar>
      <DataList
        label="Project activity"
        ordered
        items={data?.data ?? []}
        getItemKey={(entry) => entry.id}
        renderItem={(entry) => {
          const href = projectActivityHref(contractId, entry);
          const label = activityLabel(entry.action);
          return (
            <ListItem
              title={label}
              description={entry.summary}
              meta={
                <>
                  {activityActor(entry, viewer)} ·{" "}
                  <time dateTime={entry.occurredAt}>
                    {formatDateTime(entry.occurredAt, { timeZone })}
                  </time>
                </>
              }
            >
              {entry.reason ? (
                <p className="text-sm break-words">
                  <span className="font-medium">
                    {activityReasonLabel(entry.action)}:{" "}
                  </span>
                  <span className="whitespace-pre-line">{entry.reason}</span>
                </p>
              ) : null}
              {href ? (
                <Link
                  href={href}
                  aria-label={`Open: ${label}`}
                  className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"
                >
                  {entry.entityType === "milestone"
                    ? "Open milestone"
                    : "Open stages"}
                  <RiArrowRightLine aria-hidden="true" className="size-3.5" />
                </Link>
              ) : null}
            </ListItem>
          );
        }}
        isLoading={activity.isLoading}
        loadingLabel="Loading activity…"
        error={
          activity.error
            ? getApiErrorMessage(activity.error, "Unable to load the activity.")
            : null
        }
        onRetry={() => void activity.refetch()}
        empty={
          <DataTableEmpty
            title={
              action ? "No activity of this kind" : "No project activity yet"
            }
            description="Stage and milestone changes your company makes appear here."
          />
        }
        pagination={
          data
            ? {
                meta: data.meta,
                itemLabel: "activity records",
                isFetching: activity.isFetching,
                onPageChange: pagination.setPage,
                onPageSizeChange: pagination.setLimit,
              }
            : undefined
        }
      />
    </ListCard>
  );
}
