"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { RiHistoryLine, RiRefreshLine } from "@remixicon/react";
import type { AssignableContractWorkspace } from "@contractflow/contracts-schema";
import { Button } from "@workspace/ui/components/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@workspace/ui/components/empty";
import {
  DataTableError,
  DataTableSkeleton,
} from "@/components/data-table/data-table";
import { DataTableSearch } from "@/components/data-table/data-table-toolbar";
import {
  FilterSelect,
  type FilterSelectOption,
} from "@/components/data-table/filter-select";
import { ListCard } from "@/components/data-table/list-card";
import { DatePicker } from "@/components/forms/date-picker";
import { DataPagination } from "@/components/pagination/data-pagination";
import { useKeepPageInRange, usePagination } from "@/hooks/use-pagination";
import { useSearchTerm } from "@/hooks/use-search-term";
import { useUserTimeZone } from "@/hooks/use-user-time-zone";
import { getApiErrorMessage, getApiErrorStatus } from "@/lib/apiError";
import { cn } from "@/lib/utils";
import {
  useGetContractActivityActorsQuery,
  useGetContractActivityQuery,
  type ContractActivityItem,
} from "@/services/contractApi";
import { contractSectionHref } from "../contract-sections";
import {
  NO_ACTIVITY_FILTERS,
  actorOptionLabel,
  describeActivityFilters,
  readActivityView,
  toActivityQueryFilters,
  writeActivityView,
  type ActivityFilterValues,
} from "./activity-filters";
import {
  STATUS_CHANGE_ACTION,
  activityWhere,
  isActivityAction,
} from "./activity-labels";
import {
  ACTIVITY_COLUMN_HEADERS,
  ActivityTable,
  type ActivityLink,
  type ActivityViewer,
} from "./activity-table";

/**
 * A contract's activity: what members of the viewer's company did, newest
 * first, with its filters. The API requires a contract role, scopes entries
 * to the caller's company and leaves out workspaces they hold no role in;
 * this only presents what it returns.
 */
export function ActivityLog({
  companyId,
  contractId,
  title,
  description,
  tableLabel,
  viewKey,
  viewer,
  actions,
  workspace,
  workspaces = [],
  link,
  emptyDescription,
}: {
  companyId: string;
  contractId: string;
  title: string;
  description: ReactNode;
  /** The table's accessible name. */
  tableLabel: string;
  /** Where this log's filters and page are kept between visits. */
  viewKey: string;
  viewer?: ActivityViewer;
  /** The action filter's choices. */
  actions: readonly FilterSelectOption[];
  /** Only this workspace's entries; there is then no workspace filter. */
  workspace?: AssignableContractWorkspace;
  /** The workspace filter's choices: those the viewer can open. */
  workspaces?: readonly AssignableContractWorkspace[];
  link: (entry: ContractActivityItem) => ActivityLink | null;
  emptyDescription: string;
}) {
  const timeZone = useUserTimeZone();
  // Restores this log's filters and page after visiting another screen.
  const [saved] = useState(() => readActivityView(viewKey));
  const pagination = usePagination(saved?.limit ?? 10, saved?.page);
  const [choices, setChoices] = useState<ActivityFilterValues>(
    saved?.values ?? NO_ACTIVITY_FILTERS,
  );
  const search = useSearchTerm(pagination.resetPage, saved?.values.search);
  const values: ActivityFilterValues = { ...choices, search: search.term };
  const view = JSON.stringify({
    values,
    page: pagination.page,
    limit: pagination.limit,
  });
  useEffect(() => writeActivityView(viewKey, view), [viewKey, view]);

  const { filters, rangeError } = toActivityQueryFilters(values, timeZone);
  const activity = useGetContractActivityQuery(
    {
      companyId,
      contractId,
      page: pagination.page,
      limit: pagination.limit,
      ...filters,
      ...(workspace ? { workspace } : {}),
    },
    // An audit trail should be current whenever it is opened.
    { refetchOnMountOrArgChange: true },
  );
  // currentData belongs to exactly these arguments, so a slower response for
  // earlier filters never replaces the results of newer ones.
  const data = activity.currentData;
  useKeepPageInRange(data?.meta, pagination.setPage);

  const loading = activity.isLoading || (activity.isFetching && !data);
  const noAccess = getApiErrorStatus(activity.error) === 403;
  // The member list is fetched once the activity has loaded, never for
  // someone the API refuses. `data` keeps the last result while new filters
  // load, so the list stays put between filter changes.
  const actors =
    useGetContractActivityActorsQuery(
      { companyId, contractId },
      { skip: !activity.data },
    ).currentData ?? [];

  const update = (patch: Partial<ActivityFilterValues>) => {
    setChoices((current) => ({ ...current, ...patch }));
    pagination.resetPage();
  };
  const clearChoices = () => update(NO_ACTIVITY_FILTERS);
  const chosen = Object.entries(choices).some(
    ([name, value]) => name !== "search" && Boolean(value),
  );
  const filtered = chosen || Boolean(search.term);
  const summary = describeActivityFilters(values, actors, viewer?.membershipId);
  const entries = (data?.data ?? []).filter(
    (entry) => entry.action !== STATUS_CHANGE_ACTION,
  );
  const hiddenStatusChanges = (data?.data.length ?? 0) - entries.length;
  const historyLink = (
    <Link
      href={contractSectionHref(contractId, "history")}
      className="text-primary underline-offset-4 hover:underline"
    >
      status history
    </Link>
  );
  const hasWorkspaceFilter = workspaces.length > 0;

  return (
    <ListCard
      title={title}
      description={description}
      action={
        noAccess ? null : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={activity.isFetching}
            onClick={() => void activity.refetch()}
          >
            <RiRefreshLine
              aria-hidden="true"
              data-icon="inline-start"
              className={cn(activity.isFetching && "motion-safe:animate-spin")}
            />
            Refresh
          </Button>
        )
      }
    >
      {noAccess ? null : (
        <div className="space-y-3">
          {/* Six equal cells: two rows of three on laptops, three of two on
              tablets. Without the workspace filter the search takes two. */}
          <div className="grid gap-2 min-[22.5rem]:grid-cols-2 lg:grid-cols-3">
            <DataTableSearch
              id="activity-search"
              label={`Search ${title.toLowerCase()}`}
              formLabel={title}
              placeholder="Search a person or description"
              value={search.input}
              onChange={search.setInput}
              onSubmit={search.submit}
              onClear={search.clear}
              className={cn(
                "min-[22.5rem]:col-span-2 sm:max-w-none",
                hasWorkspaceFilter && "sm:col-span-1",
              )}
            />
            {hasWorkspaceFilter ? (
              <FilterSelect
                id="activity-workspace"
                label="Workspace"
                value={values.workspace}
                options={[
                  { value: "", label: "All workspaces" },
                  ...workspaces.map((value) => ({
                    value,
                    label: activityWhere(value),
                  })),
                ]}
                onChange={(next) =>
                  update({
                    workspace: workspaces.find((value) => value === next) ?? "",
                  })
                }
                className="min-[22.5rem]:col-span-2 sm:col-span-1"
              />
            ) : null}
            <FilterSelect
              id="activity-action"
              label="Action"
              value={values.action}
              options={[{ value: "", label: "All actions" }, ...actions]}
              onChange={(action) =>
                update({ action: isActivityAction(action) ? action : "" })
              }
            />
            <FilterSelect
              id="activity-actor"
              label="Performed by"
              value={values.actorUserId}
              options={[
                { value: "", label: "Anyone" },
                ...actors.map((actor) => ({
                  value: actor.actorUserId,
                  label: actorOptionLabel(actor, viewer?.membershipId),
                })),
              ]}
              onChange={(actorUserId) => update({ actorUserId })}
            />
            {(["fromDay", "toDay"] as const).map((field) => {
              const name = field === "fromDay" ? "From" : "To";
              return (
                <div key={field} className="min-w-0">
                  <label htmlFor={`activity-${field}`} className="sr-only">
                    {name} date
                  </label>
                  <DatePicker
                    id={`activity-${field}`}
                    placeholder={name}
                    value={values[field]}
                    aria-invalid={rangeError ? true : undefined}
                    aria-describedby={
                      rangeError ? "activity-range-error" : undefined
                    }
                    onValueChange={(day) => update({ [field]: day })}
                  />
                </div>
              );
            })}
          </div>
          {rangeError ? (
            <p
              id="activity-range-error"
              role="alert"
              className="text-sm text-destructive-soft-foreground"
            >
              {rangeError}
            </p>
          ) : null}
          {/* Only for the dropdowns and dates: the search has its own ✕. */}
          {chosen ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-ms-3"
              onClick={clearChoices}
            >
              Reset filters
            </Button>
          ) : null}
          <p aria-live="polite" className="sr-only">
            {summary}
          </p>
        </div>
      )}
      {activity.error && !data ? (
        noAccess ? (
          <div className="space-y-1 py-2">
            <p className="text-sm font-medium">
              Activity is shared with the contract team
            </p>
            <p className="text-sm text-muted-foreground">
              Only people who hold a role on this contract can see its activity.
              A Company Administrator can assign contract roles from the Roles
              section. The {historyLink} stays available.
            </p>
          </div>
        ) : (
          <DataTableError
            message={getApiErrorMessage(
              activity.error,
              "Unable to load contract activity.",
            )}
            onRetry={() => void activity.refetch()}
          />
        )
      ) : loading ? (
        <DataTableSkeleton
          label="Loading contract activity"
          columns={[...ACTIVITY_COLUMN_HEADERS, ""]}
          rows={3}
        />
      ) : data && data.meta.totalItems > 0 ? (
        <div className="space-y-5">
          {entries.length ? (
            <ActivityTable
              label={tableLabel}
              entries={entries}
              viewer={viewer}
              timeZone={timeZone}
              link={link}
            />
          ) : null}
          {hiddenStatusChanges > 0 ? (
            <p className="text-xs text-muted-foreground">
              {hiddenStatusChanges === 1
                ? "1 status change on this page is"
                : `${hiddenStatusChanges} status changes on this page are`}{" "}
              listed in the {historyLink}.
            </p>
          ) : null}
          <DataPagination
            meta={data.meta}
            itemLabel="activity records"
            isFetching={activity.isFetching}
            onPageChange={pagination.setPage}
            onPageSizeChange={pagination.setLimit}
          />
        </div>
      ) : (
        <Empty className="p-6">
          <EmptyHeader>
            <EmptyMedia variant="icon" className="rounded-full">
              <RiHistoryLine aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle className="text-sm">
              {filtered
                ? "No activity matches these filters"
                : "No activity yet"}
            </EmptyTitle>
            <EmptyDescription className="text-xs">
              {filtered
                ? "Try other words, a wider date range, another person or another action."
                : emptyDescription}
            </EmptyDescription>
          </EmptyHeader>
          {filtered ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                search.clear();
                clearChoices();
              }}
            >
              Clear filters
            </Button>
          ) : null}
        </Empty>
      )}
    </ListCard>
  );
}
