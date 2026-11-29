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
import { formatCalendarDate, formatMoneyMinor } from "@/lib/format";
import { useGetContractVariationSummaryQuery } from "@/services/variationsApi";
import { contractWorkspaceHref } from "../contract-workspaces";
import { Detail } from "./project-ui";
import { formatAmountChange } from "./variation-record";
import { formatDays } from "./variation-rules";

/**
 * The contract's value and end date, original and as varied by approved
 * variations, with what is still pending kept apart.
 */
export function VariationSummaryCard({
  companyId,
  contractId,
}: {
  companyId: string;
  contractId: string;
}) {
  const summary = useGetContractVariationSummaryQuery({
    companyId,
    contractId,
  });
  const data = summary.currentData;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h3>Value and end date</h3>
        </CardTitle>
        <CardDescription>
          Approved variations change the current value and the revised end date.
          Pending ones are proposals and change nothing yet.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {summary.isLoading ? (
          <Skeleton className="h-16 w-full" />
        ) : !data ? (
          <p className="text-sm text-muted-foreground">
            {getApiErrorMessage(
              summary.error,
              "The summary is unavailable right now.",
            )}
          </p>
        ) : (
          <div className="space-y-4">
            <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Detail label="Original value">
                {formatMoneyMinor(data.originalValueMinor, data.currencyCode)}
              </Detail>
              <Detail label="Current value">
                {formatMoneyMinor(data.currentValueMinor, data.currencyCode)}
              </Detail>
              <Detail label="Original end date">
                {formatCalendarDate(data.endDate)}
              </Detail>
              <Detail label="Revised end date">
                {data.revisedEndDate
                  ? formatCalendarDate(data.revisedEndDate)
                  : "No approved time change"}
              </Detail>
            </dl>
            <dl className="grid gap-4 rounded-xl bg-muted/50 p-3 sm:grid-cols-2">
              <Detail label={`Approved variations (${data.approvedCount})`}>
                {formatAmountChange(
                  data.approvedAmountMinor,
                  data.currencyCode,
                )}{" "}
                · {formatDays(data.approvedTimeDays)}
              </Detail>
              <Detail label={`Pending variations (${data.pendingCount})`}>
                {formatAmountChange(data.pendingAmountMinor, data.currencyCode)}{" "}
                · {formatDays(data.pendingTimeDays)}
              </Detail>
            </dl>
            <Link
              href={contractWorkspaceHref(contractId, "project", "variations")}
              className="text-sm text-primary underline-offset-4 hover:underline"
            >
              All variations
            </Link>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
