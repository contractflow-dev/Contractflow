"use client";

import Link from "next/link";
import { useState } from "react";
import { RiArrowRightLine } from "@remixicon/react";
import { EHseActionStatus } from "@contractflow/contracts-schema";
import { Alert, AlertDescription } from "@workspace/ui/components/alert";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";
import { Skeleton } from "@workspace/ui/components/skeleton";
import {
  DataTable,
  DataTableEmpty,
  type DataTableColumn,
} from "@/components/data-table/data-table";
import { DataTableFilters } from "@/components/data-table/data-table-filters";
import { DataTableToolbar } from "@/components/data-table/data-table-toolbar";
import { ListCard } from "@/components/data-table/list-card";
import { TONE_VARIANT } from "@/components/status-badge/status-badge";
import { useKeepPageInRange, usePagination } from "@/hooks/use-pagination";
import { getApiErrorMessage } from "@/lib/apiError";
import { formatCalendarDate } from "@/lib/format";
import {
  useGetCorrectiveActionsQuery,
  useGetHseSummaryQuery,
  type HseCorrectiveAction,
} from "@/services/incidentsApi";
import { contractWorkspaceHref } from "../contract-workspaces";
import { Detail, ProjectStatusNotice } from "../project/project-ui";
import { incidentHref } from "./hse-incidents";
import { inspectionHref } from "./inspection-rules";
import {
  ACTION_STATUS,
  PRIORITY,
  type IncidentContext,
} from "./incident-rules";

/** The HSE overview's figures, all from the API. */
export function HseSummaryCard({
  incidents: context,
}: {
  incidents: IncidentContext;
}) {
  const { companyId, contractId } = context;
  const summary = useGetHseSummaryQuery({ companyId, contractId });
  const data = summary.currentData;
  const base = (view: "incidents" | "inspections" | "corrective-actions") =>
    contractWorkspaceHref(contractId, "hse", view);
  return (
    <div className="space-y-4">
      <ProjectStatusNotice notice={context.permissions.statusNotice} />
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Safety position</h2>
          </CardTitle>
          <CardDescription>
            Incidents and inspections on the contract&apos;s sites, and what is
            being done about them.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {summary.isLoading ? (
            <div
              role="status"
              aria-label="Loading the safety position"
              className="grid gap-4 sm:grid-cols-3"
            >
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
            </div>
          ) : summary.error || !data ? (
            <Alert variant="destructive">
              <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
                <span>
                  {getApiErrorMessage(
                    summary.error,
                    "Unable to load the safety position.",
                  )}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void summary.refetch()}
                >
                  Retry
                </Button>
              </AlertDescription>
            </Alert>
          ) : (
            <>
              <dl className="grid gap-4 sm:grid-cols-3">
                <Detail label="Open incidents">{data.openIncidents}</Detail>
                <Detail label="Awaiting closure">{data.awaitingClosure}</Detail>
                <Detail label="Not yet reported to the authority">
                  {data.notifiablePending}
                </Detail>
                <Detail label="Open corrective actions">
                  {data.openActions}
                </Detail>
                <Detail label="Overdue actions">
                  {data.overdueActions ? (
                    <Badge variant="destructive">{data.overdueActions}</Badge>
                  ) : (
                    0
                  )}
                </Detail>
                <Detail label="Lost time">
                  {data.lostTimeDays} day{data.lostTimeDays === 1 ? "" : "s"}
                </Detail>
                <Detail label="Inspections scheduled">
                  {data.inspectionsScheduled}
                </Detail>
                <Detail label="Inspections overdue">
                  {data.inspectionsOverdue ? (
                    <Badge variant="destructive">
                      {data.inspectionsOverdue}
                    </Badge>
                  ) : (
                    0
                  )}
                </Detail>
                <Detail label="Failed inspections">
                  {data.failedInspections}
                </Detail>
              </dl>
              <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
                <Link
                  href={base("incidents")}
                  className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline"
                >
                  All incidents
                  <RiArrowRightLine aria-hidden="true" className="size-3.5" />
                </Link>
                <Link
                  href={base("inspections")}
                  className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline"
                >
                  All inspections
                  <RiArrowRightLine aria-hidden="true" className="size-3.5" />
                </Link>
                <Link
                  href={base("corrective-actions")}
                  className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline"
                >
                  All corrective actions
                  <RiArrowRightLine aria-hidden="true" className="size-3.5" />
                </Link>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/** Every corrective action on the contract, soonest due first. */
export function HseCorrectiveActions({
  incidents: context,
}: {
  incidents: IncidentContext;
}) {
  const { companyId, contractId, permissions } = context;
  const pagination = usePagination(20);
  const [status, setStatus] = useState<EHseActionStatus | "">("");
  const [overdue, setOverdue] = useState(false);
  const list = useGetCorrectiveActionsQuery({
    companyId,
    contractId,
    page: pagination.page,
    limit: pagination.limit,
    ...(status ? { status } : {}),
    ...(overdue ? { overdue: true } : {}),
  });
  useKeepPageInRange(list.currentData?.meta, pagination.setPage);

  const columns: ReadonlyArray<DataTableColumn<HseCorrectiveAction>> = [
    {
      id: "action",
      header: "Action",
      wrap: true,
      className: "min-w-56",
      cell: (action) => (
        <>
          <span className="block break-words">{action.description}</span>
          {action.hseIncidentId ? (
            <Link
              href={incidentHref(contractId, "hse", action.hseIncidentId)}
              className="text-xs text-primary underline-offset-4 hover:underline"
            >
              {action.incidentReference}
            </Link>
          ) : action.hseInspectionId ? (
            <Link
              href={inspectionHref(contractId, action.hseInspectionId)}
              className="text-xs text-primary underline-offset-4 hover:underline"
            >
              {action.inspectionReference}
            </Link>
          ) : null}
        </>
      ),
    },
    {
      id: "status",
      header: "Status",
      cell: (action) => {
        const { label, tone } = ACTION_STATUS[action.status];
        return (
          <span className="flex flex-wrap gap-1">
            <Badge variant={TONE_VARIANT[tone]}>{label}</Badge>
            {action.isOverdue ? (
              <Badge variant="destructive">Overdue</Badge>
            ) : null}
          </span>
        );
      },
    },
    {
      id: "due",
      header: "Due",
      cell: (action) => formatCalendarDate(action.dueDate),
    },
    {
      id: "owner",
      header: "Who",
      hideBelow: "md",
      wrap: true,
      cell: (action) => action.assigneeName ?? "Assigned member",
    },
    {
      id: "priority",
      header: "Priority",
      hideBelow: "lg",
      cell: (action) => PRIORITY[action.priority],
    },
  ];

  return (
    <div className="space-y-4">
      <ProjectStatusNotice notice={permissions.statusNotice} />
      <ListCard
        title="Corrective actions"
        description="Actions raised from incident investigations and inspection findings. They are completed and verified on their incident's or inspection's page."
      >
        <DataTableToolbar>
          <DataTableFilters
            label="corrective actions"
            fields={[
              {
                kind: "select",
                id: "status",
                group: "Action",
                label: "Status",
                value: status,
                options: [
                  { value: "", label: "Any status" },
                  ...Object.values(EHseActionStatus).map((value) => ({
                    value,
                    label: ACTION_STATUS[value].label,
                  })),
                ],
              },
              {
                kind: "select",
                id: "overdue",
                group: "Action",
                label: "Due",
                value: overdue ? "overdue" : "",
                options: [
                  { value: "", label: "Any" },
                  { value: "overdue", label: "Overdue only" },
                ],
              },
            ]}
            onApply={(next) => {
              setStatus(next.status as EHseActionStatus | "");
              setOverdue(next.overdue === "overdue");
              pagination.resetPage();
            }}
          />
        </DataTableToolbar>
        <DataTable
          label="Corrective actions"
          columns={columns}
          rows={list.currentData?.data ?? []}
          getRowKey={(action) => action.id}
          isLoading={list.isLoading}
          loadingLabel="Loading corrective actions…"
          error={
            list.error
              ? getApiErrorMessage(
                  list.error,
                  "Unable to load the corrective actions.",
                )
              : null
          }
          onRetry={() => void list.refetch()}
          empty={
            <DataTableEmpty
              title={
                status || overdue
                  ? "No actions match"
                  : "No corrective actions yet"
              }
              description={
                status || overdue
                  ? undefined
                  : "Actions appear here once an investigation or an inspection raises them."
              }
            />
          }
          pagination={
            list.currentData
              ? {
                  meta: list.currentData.meta,
                  itemLabel: "actions",
                  isFetching: list.isFetching,
                  onPageChange: pagination.setPage,
                  onPageSizeChange: pagination.setLimit,
                }
              : undefined
          }
        />
      </ListCard>
    </div>
  );
}
