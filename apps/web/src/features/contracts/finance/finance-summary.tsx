"use client";

import Link from "next/link";
import { RiArrowRightLine } from "@remixicon/react";
import { Alert, AlertDescription } from "@workspace/ui/components/alert";
import { Button } from "@workspace/ui/components/button";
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
import { useGetFinanceSummaryQuery } from "@/services/invoicesApi";
import { contractWorkspaceHref } from "../contract-workspaces";
import { Detail, ProjectStatusNotice } from "../project/project-ui";
import { financeSides, type FinanceContext } from "./invoice-rules";

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

/** What waits on payments, or a plain link when nothing does. */
function paymentsLink(awaitingApproval: number, awaitingReceipt: number) {
  const parts = [
    awaitingApproval
      ? `${plural(awaitingApproval, "payment")} awaiting approval`
      : null,
    awaitingReceipt
      ? `${plural(awaitingReceipt, "payment")} awaiting receipt`
      : null,
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : "All payments";
}

/**
 * The contract's financial position on the Finance overview: what has been
 * billed, certified and paid, the retention held and the advance recovered.
 * Every figure comes from the API.
 */
export function FinanceSummaryCard({ finance }: { finance: FinanceContext }) {
  const { companyId, contractId, contract, permissions } = finance;
  const sides = financeSides(contract);
  const summary = useGetFinanceSummaryQuery({ companyId, contractId });
  const data = summary.currentData;
  const money = (amount: string) =>
    formatMoneyMinor(amount, data?.currencyCode ?? contract.currencyCode);
  const invoices = contractWorkspaceHref(contractId, "finance", "invoices");

  return (
    <div className="space-y-4">
      <ProjectStatusNotice notice={permissions.statusNotice} />
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Financial position</h2>
          </CardTitle>
          <CardDescription>
            Gross amounts invoiced by the {sides.issuer}, before deductions and
            taxes.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {summary.isLoading ? (
            <div
              role="status"
              aria-label="Loading the financial position"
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
                    "Unable to load the financial position.",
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
              <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <Detail label="Contract value">
                  <span className="tabular-nums">
                    {money(data.currentValueMinor)}
                  </span>
                  {data.currentValueMinor !== data.originalValueMinor ? (
                    <span className="block text-xs text-muted-foreground">
                      Originally {money(data.originalValueMinor)}
                    </span>
                  ) : null}
                </Detail>
                <Detail label="Invoiced">
                  <span className="tabular-nums">
                    {money(data.billedMinor)}
                  </span>
                </Detail>
                <Detail label="Certified">
                  <span className="tabular-nums">
                    {money(data.certifiedMinor)}
                  </span>
                </Detail>
                <Detail label="Paid">
                  <span className="tabular-nums">{money(data.paidMinor)}</span>
                </Detail>
                <Detail label="Retention held">
                  <span className="tabular-nums">
                    {money(data.retentionHeldMinor)}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    Released after the defects liability period, on{" "}
                    {formatCalendarDate(data.retentionReleaseDate)}
                  </span>
                </Detail>
                <Detail label="Advance recovered">
                  <span className="tabular-nums">
                    {money(data.advanceRecoveredMinor)}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    of {money(data.advanceTotalMinor)}
                  </span>
                </Detail>
              </dl>
              <div className="flex flex-wrap gap-x-6 gap-y-2">
                <Link
                  href={invoices}
                  className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"
                >
                  {data.awaitingCertification
                    ? `${plural(data.awaitingCertification, "invoice")} awaiting certification`
                    : "All invoices"}
                  <RiArrowRightLine aria-hidden="true" className="size-3.5" />
                </Link>
                <Link
                  href={contractWorkspaceHref(
                    contractId,
                    "finance",
                    "payments",
                  )}
                  className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"
                >
                  {paymentsLink(
                    data.paymentsAwaitingApproval,
                    data.paymentsAwaitingReceipt,
                  )}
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
