"use client";

import Link from "next/link";
import {
  RiAddLine,
  RiArrowRightLine,
  RiBriefcaseLine,
  RiCalendarCloseLine,
  RiFileTextLine,
  RiPauseCircleLine,
  RiRefreshLine,
  RiShieldCrossLine,
  RiUserAddLine,
} from "@remixicon/react";
import {
  EContractStatus,
  type ICompanyDashboardContractResponse,
  type ICompanyDashboardResponse,
} from "@contractflow/contracts-schema";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@workspace/ui/components/alert";
import { Button, buttonVariants } from "@workspace/ui/components/button";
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
  type DataTableColumn,
} from "@/components/data-table/data-table";
import { PageHeader } from "@/components/page-header/page-header";
import { ContractsInProgress } from "../contracts-in-progress";
import { useGreeting } from "../use-greeting";
import { StatusBadge } from "@/components/status-badge/status-badge";
import { useUserTimeZone } from "@/hooks/use-user-time-zone";
import { getApiErrorMessage } from "@/lib/apiError";
import {
  daysUntilCalendarDate,
  formatCalendarDate,
  formatDate,
  formatNumber,
  resolveTimeZone,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { useGetCompanyDashboardQuery } from "@/features/companies";
import { useGetCompanyContractProgressQuery } from "@/services/deliveryApi";
import { useGetCurrentUserQuery } from "@/services/authApi";
import { CompanyAdminShell } from "@/features/companies/CompanyAdminShell";
import { CompanyVerificationNotice } from "@/features/companies/company-verification-notice";
import { TEAM_PATH } from "@/features/companies/company-navigation";
import {
  NEW_CONTRACT_PATH,
  contractsByStatusHref,
} from "@/features/contracts/contract-sections";
import { IncomingContractInvitations } from "@/features/contracts/components/incoming-contract-invitations";

/** The Team page with its Invite member dialog open. */
const TEAM_INVITE_HREF = `${TEAM_PATH}?dialog=invite`;

export function CompanyDashboardView() {
  return (
    <CompanyAdminShell>
      {(access) => (
        <div className="space-y-4">
          <CompanyVerificationNotice company={access.company} />
          <DashboardContent companyId={access.company.id} />
        </div>
      )}
    </CompanyAdminShell>
  );
}

function DashboardContent({ companyId }: { companyId: string }) {
  const {
    currentData: data,
    error,
    isLoading,
    isFetching,
    refetch,
  } = useGetCompanyDashboardQuery(
    { companyId },
    { refetchOnMountOrArgChange: true },
  );
  // Its own request, so it never holds up the rest of the dashboard.
  const hasContracts = (data?.summary.totalContractCount ?? 0) > 0;
  const progress = useGetCompanyContractProgressQuery(
    { companyId },
    { refetchOnMountOrArgChange: true, skip: !hasContracts },
  );
  const { data: user } = useGetCurrentUserQuery();
  const timeZone = useUserTimeZone();
  const firstTime = data?.summary.totalContractCount === 0;
  // "Good morning, Ari" for a few seconds, then "Overview".
  const greeting = useGreeting();

  return (
    // 24px between the page's parts, 16px between the cards of one.
    <div className="space-y-6">
      <PageHeader
        title={
          // The greeting, then the page's name; each fades in as it comes.
          <span
            key={greeting ? "greeting" : "title"}
            className="motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-500"
          >
            {greeting
              ? `${greetingFor(timeZone)}${user?.firstName ? `, ${user.firstName}` : ""}`
              : "Overview"}
          </span>
        }
        description={
          firstTime
            ? "Welcome to your ContractFlow workspace. Let’s get your contract operations up and running."
            : "Here’s where your contracts stand today."
        }
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void refetch();
                if (hasContracts) void progress.refetch();
              }}
              disabled={isFetching}
              className="bg-card"
            >
              <RiRefreshLine
                className={cn(isFetching && "motion-safe:animate-spin")}
                data-icon="inline-start"
                aria-hidden="true"
              />
              Refresh
            </Button>
            {/* A new company's getting-started card offers these instead. */}
            {firstTime ? null : (
              <>
                <Link
                  href={TEAM_INVITE_HREF}
                  className={cn(
                    buttonVariants({ variant: "outline", size: "sm" }),
                    "bg-card",
                  )}
                >
                  <RiUserAddLine data-icon="inline-start" aria-hidden="true" />
                  Invite members
                </Link>
                <Link
                  href={NEW_CONTRACT_PATH}
                  className={buttonVariants({ size: "sm" })}
                >
                  <RiAddLine data-icon="inline-start" aria-hidden="true" />
                  Create contract
                </Link>
              </>
            )}
          </>
        }
      />

      {/* After the page heading, so the outline stays <h1> then <h2>. */}
      <IncomingContractInvitations companyId={companyId} />

      {isLoading ? (
        <div role="status" aria-label="Loading company dashboard">
          <Skeleton className="h-32 rounded-3xl" />
        </div>
      ) : error ? (
        <Alert
          variant="destructive"
          className="sm:flex sm:items-center sm:justify-between sm:gap-4"
        >
          <div>
            <AlertTitle>Dashboard data could not be loaded</AlertTitle>
            <AlertDescription>
              {getApiErrorMessage(error, "Please retry the request.")}
            </AlertDescription>
          </div>
          <Button
            variant="outline"
            onClick={() => void refetch()}
            className="mt-3 self-start sm:mt-0 sm:self-auto"
          >
            Retry
          </Button>
        </Alert>
      ) : data ? (
        <>
          <PortfolioHealth data={data} />
          {hasContracts ? (
            // What needs attention first, side by side on wide screens. Each
            // card keeps its own height, so a short list leaves no empty box.
            <div className="grid gap-4 xl:grid-cols-[2fr_1fr] xl:items-start">
              <ContractsInProgress
                data={progress.currentData}
                error={progress.error}
                onRetry={() => void progress.refetch()}
                className={PROGRESS_CARD}
              />
              <EndingSoon data={data} />
              <RecentActivity
                data={data}
                timeZone={timeZone}
                className="xl:col-span-2"
              />
            </div>
          ) : (
            <GettingStarted />
          )}
        </>
      ) : null}
    </div>
  );
}

/** Contract progress: outlined in green. */
const PROGRESS_CARD = "ring-success/25 dark:ring-success/35";

function PortfolioHealth({ data }: { data: ICompanyDashboardResponse }) {
  const health = data.portfolioHealth;
  const tiles = [
    {
      label: "Active contracts",
      href: contractsByStatusHref(EContractStatus.ACTIVE),
      icon: RiBriefcaseLine,
      value: data.summary.activeContractCount,
      description: "Contracts in progress, across all departments.",
      risk: false,
    },
    {
      label: "Stalled contracts",
      href: null,
      icon: RiPauseCircleLine,
      value: health.stalledContractCount,
      description: `Active, with no recorded change in ${health.stalledAfterDays}+ days.`,
      risk: true,
    },
    {
      label: "Non-compliant contractors",
      href: null,
      icon: RiShieldCrossLine,
      value: health.nonCompliantContractorCount,
      description: "With an expired, rejected or non-compliant record.",
      risk: true,
    },
    {
      label: "Payments overdue",
      href: null,
      icon: RiCalendarCloseLine,
      value: health.overduePaymentCount,
      description: "Unpaid invoices past their due date.",
      risk: true,
    },
  ];
  return (
    // Each figure is a card of its own, straight on the page.
    <section aria-labelledby="portfolio-heading">
      <div className="mb-2">
        <h2 id="portfolio-heading" className="type-section-title">
          Portfolio health
        </h2>
        <p className="text-sm text-muted-foreground">
          What’s holding up progress, plus payment and compliance risk.
        </p>
      </div>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map(({ label, href, icon: Icon, value, description, risk }) => {
          // Colour only for a risk that exists; the label says which it is.
          const alert = risk && value > 0;
          return (
            <li key={label}>
              {/* Only a card that opens something reacts to the pointer. */}
              <Card
                size="sm"
                highlight={href !== null}
                className="relative h-full has-focus-visible:ring-3 has-focus-visible:ring-ring/30"
              >
                <CardContent className="flex items-start gap-3">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "grid size-9 shrink-0 place-items-center rounded-xl",
                      alert
                        ? "bg-destructive/10 text-destructive-soft-foreground"
                        : "bg-accent text-accent-foreground",
                    )}
                  >
                    <Icon className="size-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium">
                      {href ? (
                        // Its link covers the card, so all of it can be pressed.
                        <Link
                          href={href}
                          className="inline-flex items-center gap-1 outline-none after:absolute after:inset-0"
                        >
                          {label}
                          <RiArrowRightLine
                            aria-hidden="true"
                            className="size-4"
                          />
                        </Link>
                      ) : (
                        label
                      )}
                    </p>
                    <p
                      className={cn(
                        "type-figure",
                        alert
                          ? "text-destructive-soft-foreground"
                          : "text-foreground",
                      )}
                    >
                      {formatNumber(value)}
                    </p>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">
                      {description}
                    </p>
                  </div>
                </CardContent>
              </Card>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** A new company's first steps, in place of the lists. */
function GettingStarted() {
  return (
    <Card>
      <CardContent>
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <span className="grid size-11 place-items-center rounded-2xl bg-muted text-muted-foreground">
            <RiFileTextLine className="size-5" aria-hidden="true" />
          </span>
          <CardTitle>
            <h2>No contracts yet</h2>
          </CardTitle>
          <p className="max-w-md text-sm leading-6 text-muted-foreground">
            Once you create a contract, its status, parties and updates show
            here and in every department workspace.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <Link href={NEW_CONTRACT_PATH} className={buttonVariants()}>
              Create a contract
            </Link>
            <Link
              href={TEAM_INVITE_HREF}
              className={buttonVariants({ variant: "outline" })}
            >
              Invite your team
            </Link>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function RecentActivity({
  data,
  timeZone,
  className,
}: {
  data: ICompanyDashboardResponse;
  timeZone?: string;
  className?: string;
}) {
  return (
    <Card className={className}>
      <CardHeader className="border-b">
        <CardTitle>
          <h2>Recent activity</h2>
        </CardTitle>
        <CardDescription>
          Contracts updated in the last 30 days, newest first.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <DataTable
          label="Recent activity"
          columns={recentActivityColumns(timeZone)}
          rows={data.recentlyUpdatedContracts}
          getRowKey={(contract) => contract.id}
          renderCard={(contract) => (
            <>
              <ContractLink contract={contract} />
              <p className="text-xs text-muted-foreground">
                End date: {formatEndDate(contract.endDate)}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <StatusBadge status={contract.status} />
                <span className="text-xs text-muted-foreground">
                  Updated <UpdatedOn contract={contract} timeZone={timeZone} />
                </span>
              </div>
            </>
          )}
          loadingLabel="Loading recent activity…"
          empty={
            <p className="py-3 text-sm text-muted-foreground">
              No contracts have been updated in the last 30 days.
            </p>
          }
        />
        <Link
          href="/dashboards/contracts"
          className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          View all contracts
          <RiArrowRightLine className="size-4" aria-hidden="true" />
        </Link>
      </CardContent>
    </Card>
  );
}

function recentActivityColumns(
  timeZone?: string,
): DataTableColumn<ICompanyDashboardContractResponse>[] {
  return [
    {
      id: "contract",
      header: "Contract",
      cell: (contract) => <ContractLink contract={contract} />,
      wrap: true,
      className: "min-w-40",
    },
    {
      id: "status",
      header: "Status",
      cell: (contract) => <StatusBadge status={contract.status} />,
    },
    {
      id: "endDate",
      header: "End date",
      cell: (contract) => formatEndDate(contract.endDate),
    },
    {
      id: "updated",
      header: "Updated",
      cell: (contract) => <UpdatedOn contract={contract} timeZone={timeZone} />,
    },
  ];
}

/** A contract's title, linking to it, over its reference number. */
function ContractLink({
  contract,
}: {
  contract: ICompanyDashboardContractResponse;
}) {
  return (
    <div className="min-w-0">
      <Link
        href={contractHref(contract.id)}
        className="font-medium break-words text-primary underline-offset-4 hover:underline"
      >
        {contract.title}
      </Link>
      <p className="text-xs text-muted-foreground">
        {contract.referenceNumber}
      </p>
    </div>
  );
}

function UpdatedOn({
  contract,
  timeZone,
}: {
  contract: ICompanyDashboardContractResponse;
  timeZone?: string;
}) {
  return (
    <time dateTime={contract.updatedAt}>
      {formatDate(contract.updatedAt, {
        timeZone,
        fallback: "Date not available",
      })}
    </time>
  );
}

function EndingSoon({ data }: { data: ICompanyDashboardResponse }) {
  return (
    <Card>
      {/* A rule under the heading, like Recent activity beside it. */}
      <CardHeader className="border-b">
        <CardTitle>
          <h2>Contracts ending soon</h2>
        </CardTitle>
        <CardDescription>
          {/* One line in the narrow column, so its rule lines up with
              Recent activity's. */}
          Active contracts ending within {data.expiryWindowDays} days.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {data.expiringContracts.length ? (
          <ul className="divide-y">
            {data.expiringContracts.map((contract) => (
              <li
                key={contract.id}
                className="grid gap-2 py-3 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-4"
              >
                <div className="min-w-0">
                  <Link
                    href={contractHref(contract.id)}
                    className="font-medium break-words text-primary underline-offset-4 hover:underline"
                  >
                    {contract.title}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {contract.referenceNumber}
                  </p>
                </div>
                <div className="flex flex-col items-start gap-1 sm:items-end sm:text-end">
                  <StatusBadge status={contract.status} />
                  <span className="text-xs text-muted-foreground">
                    {daysUntil(contract.endDate)} ·{" "}
                    <time dateTime={contract.endDate ?? undefined}>
                      {formatEndDate(contract.endDate)}
                    </time>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-3 text-sm text-muted-foreground">
            {data.summary.activeContractCount === 0
              ? "There are no active contracts for this company."
              : `No active contracts end within the next ${data.expiryWindowDays} days.`}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

/** "Good morning" / "Good afternoon" / "Good evening" in the user's time zone. */
export function greetingFor(timeZone?: string, now: Date = new Date()): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "numeric",
      hourCycle: "h23",
      timeZone: resolveTimeZone(timeZone),
    }).format(now),
  );
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function contractHref(contractId: string): string {
  return `/dashboards/contracts/${encodeURIComponent(contractId)}`;
}

function formatEndDate(value: string | null): string {
  return formatCalendarDate(value, { fallback: "Date not available" });
}

function daysUntil(value: string | null): string {
  const days = daysUntilCalendarDate(value);
  if (days === null) return "End date unavailable";
  const remaining = Math.max(0, days);
  return remaining === 0
    ? "Ends today"
    : `Ends in ${remaining} day${remaining === 1 ? "" : "s"}`;
}
