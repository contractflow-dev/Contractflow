"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  RiAddLine,
  RiArrowLeftSLine,
  RiArrowRightSLine,
  RiCheckLine,
  RiErrorWarningLine,
  RiFileEditLine,
} from "@remixicon/react";
import { ESiteDailyLogStatus } from "@contractflow/contracts-schema";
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table";
import {
  DataTable,
  DataTableEmpty,
  type DataTableColumn,
} from "@/components/data-table/data-table";
import { DataTableFilters } from "@/components/data-table/data-table-filters";
import { ListCard } from "@/components/data-table/list-card";
import { DataTableToolbar } from "@/components/data-table/data-table-toolbar";
import { TONE_VARIANT } from "@/components/status-badge/status-badge";
import { useKeepPageInRange, usePagination } from "@/hooks/use-pagination";
import { useUserTimeZone } from "@/hooks/use-user-time-zone";
import { getApiErrorMessage } from "@/lib/apiError";
import {
  formatCalendarDate,
  formatDate,
  humanizeEnumValue,
} from "@/lib/format";
import {
  useGetDailyLogCalendarQuery,
  useGetDailyLogsQuery,
  useGetProjectSitesQuery,
  type SiteDailyLog,
  type SiteDailyLogCalendarDay,
} from "@/services/dailyLogsApi";
import { DailyLogSheet } from "./daily-log-form";
import {
  DAILY_LOG_STATUS,
  calendarWindow,
  dailyLogHref,
  formatMinutes,
} from "./daily-log-rules";
import { contractToday } from "./project-rules";
import { ProjectStatusNotice, type ProjectContext } from "./project-ui";
import { addCalendarDays } from "./variation-dates";

export function DailyLogStatus({ status }: { status: ESiteDailyLogStatus }) {
  const { label, tone } = DAILY_LOG_STATUS[status];
  return <Badge variant={TONE_VARIANT[tone]}>{label}</Badge>;
}

/**
 * The contract's daily site logs: a calendar of the last two weeks per active
 * site, flagging every day with no submitted log, and the logs themselves.
 */
export function ProjectDailyLogs({ project }: { project: ProjectContext }) {
  const { companyId, contractId, contract, permissions } = project;
  const router = useRouter();
  const timeZone = useUserTimeZone();
  const today = contractToday(contract.timezone);
  const [lastDay, setLastDay] = useState(today);
  const [writing, setWriting] = useState<{
    siteId?: string;
    logDate?: string;
  } | null>(null);
  const [filters, setFilters] = useState({ siteId: "", status: "" });
  const pagination = usePagination(20);
  const range = calendarWindow(lastDay);
  const sites = useGetProjectSitesQuery({ companyId, contractId });
  const calendar = useGetDailyLogCalendarQuery({
    companyId,
    contractId,
    ...range,
  });
  const logs = useGetDailyLogsQuery({
    companyId,
    contractId,
    page: pagination.page,
    limit: pagination.limit,
    ...(filters.siteId ? { contractSiteId: filters.siteId } : {}),
    ...(filters.status
      ? { status: filters.status as ESiteDailyLogStatus }
      : {}),
  });
  useKeepPageInRange(logs.currentData?.meta, pagination.setPage);
  const siteList = sites.currentData?.data ?? [];
  const siteName = (id: string) => {
    const site = siteList.find((candidate) => candidate.id === id);
    return site ? `${site.siteCode} · ${site.name}` : "Site";
  };

  const columns: ReadonlyArray<DataTableColumn<SiteDailyLog>> = [
    {
      id: "day",
      header: "Day",
      cell: (log) => (
        <Link
          href={dailyLogHref(contractId, log.id)}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {formatCalendarDate(log.logDate)}
        </Link>
      ),
    },
    {
      id: "site",
      header: "Site",
      wrap: true,
      cell: (log) => siteName(log.contractSiteId),
    },
    {
      id: "status",
      header: "Status",
      cell: (log) => (
        <span className="flex flex-wrap items-center gap-1">
          <DailyLogStatus status={log.status} />
          {log.version > 1 ? (
            <span className="text-xs text-muted-foreground">
              v{log.version}
            </span>
          ) : null}
        </span>
      ),
    },
    {
      id: "weather",
      header: "Weather",
      hideBelow: "md",
      cell: (log) => humanizeEnumValue(log.weatherCondition),
    },
    {
      id: "workers",
      header: "Workers",
      numeric: true,
      hideBelow: "md",
      cell: (log) => log.workerCount,
    },
    {
      id: "delays",
      header: "Delays",
      hideBelow: "lg",
      cell: (log) => formatMinutes(log.weatherDelayMinutes + log.delayMinutes),
    },
    {
      id: "submitted",
      header: "Submitted",
      hideBelow: "lg",
      cell: (log) =>
        log.submittedAt ? formatDate(log.submittedAt, { timeZone }) : "Not yet",
    },
  ];

  return (
    <div className="space-y-4">
      <ProjectStatusNotice notice={permissions.statusNotice} />
      <Card>
        <CardHeader className="gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <CardTitle>
                <h2>Daily site logs</h2>
              </CardTitle>
              <CardDescription>
                One log per active site per day, written by the contractor.
                Every calendar day without a submitted log is flagged, in the
                contract&apos;s time zone ({contract.timezone}).
              </CardDescription>
            </div>
            {permissions.canWriteLogs ? (
              <Button
                type="button"
                onClick={() => setWriting({ logDate: today })}
              >
                <RiAddLine aria-hidden="true" data-icon="inline-start" />
                Write a log
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm">
              {formatCalendarDate(range.fromDay)} –{" "}
              {formatCalendarDate(range.toDay)}
              {calendar.currentData ? (
                <span className="ms-2 text-muted-foreground">
                  · {calendar.currentData.missingCount} missing
                </span>
              ) : null}
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Earlier two weeks"
                onClick={() => setLastDay(addCalendarDays(lastDay, -14))}
              >
                <RiArrowLeftSLine aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Later two weeks"
                disabled={lastDay >= today}
                onClick={() =>
                  setLastDay(
                    addCalendarDays(lastDay, 14) > today
                      ? today
                      : addCalendarDays(lastDay, 14),
                  )
                }
              >
                <RiArrowRightSLine aria-hidden="true" />
              </Button>
            </div>
          </div>
          {calendar.isLoading ? (
            <Skeleton className="h-24 w-full" />
          ) : calendar.error ? (
            <p role="alert" className="text-sm text-destructive">
              {getApiErrorMessage(
                calendar.error,
                "The calendar couldn't be loaded.",
              )}
            </p>
          ) : (
            <LogCalendar
              days={calendar.currentData?.days ?? []}
              siteName={siteName}
              onOpen={(day) =>
                day.logId
                  ? router.push(dailyLogHref(contractId, day.logId))
                  : permissions.canWriteLogs && day.missing
                    ? setWriting({
                        siteId: day.contractSiteId,
                        logDate: day.logDate,
                      })
                    : undefined
              }
            />
          )}
        </CardContent>
      </Card>

      <ListCard
        title="Logs"
        description="Newest first. Corrected versions are kept on each log's page."
      >
        <DataTableToolbar>
          <DataTableFilters
            label="logs"
            fields={[
              {
                kind: "select",
                id: "site",
                group: "Log",
                label: "Site",
                value: filters.siteId,
                options: [
                  { value: "", label: "All sites" },
                  ...siteList.map((site) => ({
                    value: site.id,
                    label: `${site.siteCode} · ${site.name}`,
                  })),
                ],
              },
              {
                kind: "select",
                id: "status",
                group: "Log",
                label: "Status",
                value: filters.status,
                options: [
                  { value: "", label: "Any status" },
                  { value: ESiteDailyLogStatus.DRAFT, label: "Draft" },
                  { value: ESiteDailyLogStatus.SUBMITTED, label: "Submitted" },
                ],
              },
            ]}
            onApply={(next) => {
              setFilters({ siteId: next.site, status: next.status });
              pagination.resetPage();
            }}
          />
        </DataTableToolbar>
        <DataTable
          label="Daily logs"
          columns={columns}
          rows={logs.currentData?.data ?? []}
          getRowKey={(log) => log.id}
          isLoading={logs.isLoading}
          loadingLabel="Loading daily logs…"
          error={
            logs.error
              ? getApiErrorMessage(logs.error, "Unable to load the daily logs.")
              : null
          }
          onRetry={() => void logs.refetch()}
          empty={
            <DataTableEmpty
              title="No daily logs yet"
              description={
                permissions.canWriteLogs
                  ? "Write the first log for one of the contract's active sites."
                  : "The contractor's Project Lead or Site Supervisor writes the daily logs."
              }
            />
          }
          pagination={
            logs.currentData
              ? {
                  meta: logs.currentData.meta,
                  itemLabel: "logs",
                  isFetching: logs.isFetching,
                  onPageChange: pagination.setPage,
                  onPageSizeChange: pagination.setLimit,
                }
              : undefined
          }
        />
      </ListCard>

      {writing ? (
        <DailyLogSheet
          project={project}
          open
          log={null}
          defaults={writing}
          onClose={() => setWriting(null)}
          onSaved={(saved) => router.push(dailyLogHref(contractId, saved.id))}
        />
      ) : null}
    </div>
  );
}

/** Sites down the side, days across: a cell per site and day. */
export function LogCalendar({
  days,
  siteName,
  onOpen,
}: {
  days: SiteDailyLogCalendarDay[];
  siteName: (id: string) => string;
  onOpen: (day: SiteDailyLogCalendarDay) => void;
}) {
  const siteIds = [
    ...new Set(days.map(({ contractSiteId }) => contractSiteId)),
  ];
  const dates = [...new Set(days.map(({ logDate }) => logDate))];
  if (!siteIds.length) {
    return (
      <p className="text-sm text-muted-foreground">
        No active sites. Logs are kept for active sites only.
      </p>
    );
  }
  return (
    <Table
      className="min-w-[40rem] border-separate border-spacing-1 text-xs"
      aria-label="Daily log calendar"
    >
      <TableHeader>
        <TableRow className="border-0 hover:bg-transparent">
          <TableHead
            scope="col"
            className="h-auto bg-transparent px-0 font-medium text-muted-foreground"
          >
            Site
          </TableHead>
          {dates.map((date) => (
            <TableHead
              key={date}
              scope="col"
              className="h-auto bg-transparent px-0 font-medium text-muted-foreground text-center"
            >
              {date.slice(8)}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {siteIds.map((siteId) => (
          <TableRow key={siteId} className="border-0 hover:bg-transparent">
            <TableHead
              scope="row"
              className="h-auto max-w-40 truncate bg-transparent px-0 font-normal"
            >
              {siteName(siteId)}
            </TableHead>
            {dates.map((date) => {
              const day = days.find(
                (d) => d.contractSiteId === siteId && d.logDate === date,
              )!;
              const label = day.missing
                ? "Missing"
                : day.status === ESiteDailyLogStatus.SUBMITTED
                  ? "Submitted"
                  : day.status === ESiteDailyLogStatus.DRAFT
                    ? "Draft"
                    : "Not due";
              return (
                <TableCell key={date} className="p-0">
                  <button
                    type="button"
                    onClick={() => onOpen(day)}
                    aria-label={`${siteName(siteId)}, ${formatCalendarDate(date)}: ${label}`}
                    className={`flex h-8 w-full items-center justify-center rounded-md border ${
                      day.missing
                        ? "border-destructive/40 bg-destructive/10 text-destructive"
                        : day.status === ESiteDailyLogStatus.SUBMITTED
                          ? "border-transparent bg-success-soft text-success-soft-foreground"
                          : "bg-muted/40 text-muted-foreground"
                    }`}
                  >
                    {day.missing ? (
                      <RiErrorWarningLine
                        aria-hidden="true"
                        className="size-4"
                      />
                    ) : day.status === ESiteDailyLogStatus.SUBMITTED ? (
                      <RiCheckLine aria-hidden="true" className="size-4" />
                    ) : day.status === ESiteDailyLogStatus.DRAFT ? (
                      <RiFileEditLine aria-hidden="true" className="size-4" />
                    ) : null}
                  </button>
                </TableCell>
              );
            })}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
