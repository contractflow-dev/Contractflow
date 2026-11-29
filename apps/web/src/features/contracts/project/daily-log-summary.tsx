"use client";

import Link from "next/link";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { getApiErrorMessage } from "@/lib/apiError";
import { useGetDailyLogCalendarQuery } from "@/services/dailyLogsApi";
import { calendarWindow, dailyLogsHref } from "./daily-log-rules";
import { contractToday } from "./project-rules";
import type { ProjectContext } from "./project-ui";

/** The last seven days: how many site-days have no submitted log. */
export function DailyLogSummaryCard({ project }: { project: ProjectContext }) {
  const { companyId, contractId, contract } = project;
  const range = calendarWindow(contractToday(contract.timezone), 7);
  const calendar = useGetDailyLogCalendarQuery({
    companyId,
    contractId,
    ...range,
  });
  const data = calendar.currentData;
  const sites = new Set(data?.days.map(({ contractSiteId }) => contractSiteId))
    .size;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h3>Daily logs, last 7 days</h3>
        </CardTitle>
        <CardDescription>
          Every calendar day without a submitted log is counted, per active
          site.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {calendar.isLoading ? (
          <Skeleton className="h-10 w-full" />
        ) : !data ? (
          <p className="text-sm text-muted-foreground">
            {getApiErrorMessage(
              calendar.error,
              "Daily logs are unavailable right now.",
            )}
          </p>
        ) : sites === 0 ? (
          <p className="text-sm text-muted-foreground">
            No active sites take daily logs.
          </p>
        ) : (
          <p className="text-sm">
            <span className="text-2xl font-semibold">{data.missingCount}</span>{" "}
            missing log{data.missingCount === 1 ? "" : "s"} across {sites} site
            {sites === 1 ? "" : "s"}
          </p>
        )}
        <Link
          href={dailyLogsHref(contractId)}
          className="text-sm text-primary underline-offset-4 hover:underline"
        >
          Daily logs
        </Link>
      </CardContent>
    </Card>
  );
}
