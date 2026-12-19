import Link from "next/link";
import { Badge } from "@workspace/ui/components/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { DataTableError } from "@/components/data-table/data-table";
import {
  CONTRACTS_PATH,
  contractSectionHref,
} from "@/features/contracts/contract-sections";
import { BpsMeter } from "@/features/contracts/project/project-ui";
import { getApiErrorMessage } from "@/lib/apiError";
import { formatCalendarDate, formatNumber } from "@/lib/format";
import type {
  CompanyContractProgress,
  CompanyContractProgressItem,
} from "@/services/deliveryApi";

/** Percentages here are whole: the Project workspace has the exact figure. */
const wholePercent = (bps: number) => Math.floor(bps / 100);

/**
 * The company's active contracts, measured by their stages, furthest
 * behind first as the API orders them. It loads apart from the rest of the
 * dashboard, so neither waits for the other.
 */
export function ContractsInProgress({
  data,
  error,
  onRetry,
  className,
}: {
  data: CompanyContractProgress | undefined;
  error: unknown;
  onRetry: () => void;
  className?: string;
}) {
  const hidden = data ? data.totalCount - data.contracts.length : 0;
  return (
    <Card className={className}>
      <CardHeader className="border-b">
        <CardTitle>
          <h3>Contracts in progress</h3>
        </CardTitle>
        <CardDescription>
          Work done across each active contract&apos;s stages, and what their
          planned dates call for by today.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {data ? (
          data.contracts.length ? (
            <>
              <ul className="divide-y">
                {data.contracts.map((contract) => (
                  <ContractProgressRow key={contract.id} contract={contract} />
                ))}
              </ul>
              {hidden > 0 ? (
                <p className="mt-4 text-xs text-muted-foreground">
                  Showing {formatNumber(data.contracts.length)} of{" "}
                  {formatNumber(data.totalCount)} active contracts.{" "}
                  <Link
                    href={CONTRACTS_PATH}
                    className="text-primary underline-offset-4 hover:underline"
                  >
                    View all contracts
                  </Link>
                </p>
              ) : null}
            </>
          ) : (
            <p className="py-3 text-sm text-muted-foreground">
              There are no active contracts yet. A contract appears here once it
              is activated.
            </p>
          )
        ) : error ? (
          <DataTableError
            message={getApiErrorMessage(
              error,
              "Unable to load contract progress.",
            )}
            onRetry={onRetry}
          />
        ) : (
          <div
            role="status"
            aria-label="Loading contract progress"
            className="space-y-3"
          >
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ContractProgressRow({
  contract,
}: {
  contract: CompanyContractProgressItem;
}) {
  const { progressBps, expectedBps, stageCount, completedStageCount } =
    contract;
  return (
    <li className="grid gap-3 py-4 first:pt-0 last:pb-0 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:items-center md:gap-6">
      <div className="min-w-0">
        <Link
          href={contractSectionHref(contract.id, "overview")}
          className="font-medium break-words text-primary underline-offset-4 hover:underline"
        >
          {contract.title}
        </Link>
        <p className="text-xs leading-5 text-muted-foreground">
          {contract.referenceNumber} · Ends{" "}
          <time dateTime={contract.endDate}>
            {formatCalendarDate(contract.endDate)}
          </time>
        </p>
      </div>
      {progressBps === null || expectedBps === null ? (
        <p className="text-sm text-muted-foreground">
          {stageCount === 0
            ? "No stages planned yet"
            : "Its stages have no share of the contract set yet"}
        </p>
      ) : (
        <div className="min-w-0 space-y-2">
          <BpsMeter
            label="Work done"
            value={wholePercent(progressBps) * 100}
            // Darker than usual, so an empty bar still shows on the card.
            className="w-full **:data-[slot=progress-track]:bg-border"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              {formatNumber(completedStageCount)} of {formatNumber(stageCount)}{" "}
              stage{stageCount === 1 ? "" : "s"} completed · Expected by today:{" "}
              {wholePercent(expectedBps)}%
            </p>
            <Badge variant={contract.isBehind ? "warning" : "success"}>
              {contract.isBehind ? "Behind" : "On track"}
            </Badge>
          </div>
        </div>
      )}
    </li>
  );
}
