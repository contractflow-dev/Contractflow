"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import {
  RiArrowRightLine,
  RiBriefcaseLine,
  RiCalendarCloseLine,
  RiFileList3Line,
  RiFileTextLine,
  RiPauseCircleLine,
  RiRefreshLine,
  RiShieldCrossLine,
  RiUserAddLine,
} from "@remixicon/react";
import type {
  ICompanyDashboardContractResponse,
  ICompanyDashboardResponse,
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
import { NEW_CONTRACT_PATH } from "@/features/contracts/contract-sections";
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
    // Each section is a card: 24px between sections, 16px between the cards
    // inside one.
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
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void refetch();
              if (hasContracts) void progress.refetch();
            }}
            disabled={isFetching}
            className="gap-2"
          >
            <RiRefreshLine
              className={cn("size-4", isFetching && "animate-spin")}
              aria-hidden="true"
            />
            Refresh
          </Button>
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
          <QuickActions data={data} />
          {/* Progress across the top, then side by side on wide screens: activity, the longer list, takes
              two thirds. Each card keeps its own height, so a short list
              doesn't leave an empty box. Without contracts only the
              getting-started steps show, at full width. */}
          <DashboardSection
            id="contract-updates-heading"
            title="Contract updates"
          >
            <div
              className={cn(
                "grid gap-4",
                hasContracts && "xl:grid-cols-[2fr_1fr] xl:items-start",
              )}
            >
              {hasContracts ? (
                <ContractsInProgress
                  data={progress.currentData}
                  error={progress.error}
                  onRetry={() => void progress.refetch()}
                  className={cn(PROGRESS_CARD, "xl:col-span-2")}
                />
              ) : null}
              <RecentActivity data={data} timeZone={timeZone} />
              <EndingSoon data={data} />
            </div>
          </DashboardSection>
        </>
      ) : null}
    </div>
  );
}

/** Contract progress: flat, its outline as strong as a quick action's but green. */
const PROGRESS_CARD = "shadow-none ring-success/25 dark:ring-success/35";

/**
 * A list inside a section's card: flat and outlined. Not tinted, as the grey
 * status badges would disappear on it.
 */
const LIST_CARD = "shadow-none ring-border dark:ring-border";

/** A section of the dashboard: one card with its heading, then its content. */
function DashboardSection({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id}>
      <Card className="max-sm:[--card-spacing:--spacing(4)]">
        <CardHeader>
          <h2 id={id} className="type-section-title">
            {title}
          </h2>
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
    </section>
  );
}

function PortfolioHealth({ data }: { data: ICompanyDashboardResponse }) {
  const health = data.portfolioHealth;
  const tiles = [
    {
      label: "Active contracts",
      icon: RiBriefcaseLine,
      value: data.summary.activeContractCount,
      description: "Contracts in progress, across all departments.",
      risk: false,
    },
    {
      label: "Stalled contracts",
      icon: RiPauseCircleLine,
      value: health.stalledContractCount,
      description: `Active, with no recorded change in ${health.stalledAfterDays}+ days.`,
      risk: true,
    },
    {
      label: "Non-compliant contractors",
      icon: RiShieldCrossLine,
      value: health.nonCompliantContractorCount,
      description: "With an expired, rejected or non-compliant record.",
      risk: true,
    },
    {
      label: "Payments overdue",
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
        {tiles.map(({ label, icon: Icon, value, description, risk }) => {
          // Colour only for a risk that exists; the label says which it is.
          const alert = risk && value > 0;
          return (
            <li key={label}>
              <Card highlight size="sm" className="h-full">
                <CardContent className="flex items-start gap-3">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "grid size-9 shrink-0 place-items-center rounded-xl",
                      alert
                        ? "bg-destructive/10 text-destructive-soft-foreground in-[[data-highlight]:hover]:text-card-foreground"
                        : "bg-accent text-accent-foreground",
                    )}
                  >
                    <Icon className="size-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{label}</p>
                    <p
                      className={cn(
                        "type-figure",
                        // Red reads poorly on the card's hover colour.
                        alert
                          ? "text-destructive-soft-foreground in-[[data-highlight]:hover]:text-card-foreground"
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

/**
 * Raised, with a hint of the brand colour in its outline (which still shows in
 * dark mode, where shadows don't), so it stands out from the flat figures.
 */
const ACTION_CARD = "shadow-md ring-primary/25 dark:ring-primary/35";

function QuickActions({ data }: { data: ICompanyDashboardResponse }) {
  const { activeMembershipCount, pendingInvitationCount } = data.summary;
  return (
    <DashboardSection id="quick-actions-heading" title="Quick actions">
      <div className="grid gap-4 md:grid-cols-2">
        <Card highlight className={ACTION_CARD}>
          <CardContent className="flex h-full flex-col gap-3">
            <div className="flex items-center gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent text-accent-foreground">
                <RiFileList3Line className="size-5" aria-hidden="true" />
              </span>
              <CardTitle>
                <h3>Create a contract</h3>
              </CardTitle>
            </div>
            <p className="text-sm leading-6 text-muted-foreground">
              Set up a contract with its parties, commercial terms and
              department workspaces. Each workspace sees it as soon as it’s
              created.
            </p>
            <Link
              href={NEW_CONTRACT_PATH}
              className={cn(buttonVariants(), "mt-auto self-start")}
            >
              Create a contract
            </Link>
          </CardContent>
        </Card>

        <Card highlight className={ACTION_CARD}>
          <CardContent className="flex h-full flex-col gap-3">
            <div className="flex items-center gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent text-accent-foreground">
                <RiUserAddLine className="size-5" aria-hidden="true" />
              </span>
              <CardTitle>
                <h3>Invite your team</h3>
              </CardTitle>
            </div>
            <p className="text-sm leading-6 text-muted-foreground">
              Add people, then give each one a role on the contracts and
              workspaces they need. {formatNumber(activeMembershipCount)} member
              {activeMembershipCount === 1 ? "" : "s"},{" "}
              {formatNumber(pendingInvitationCount)} pending invitation
              {pendingInvitationCount === 1 ? "" : "s"}.
            </p>
            <Link
              href={TEAM_INVITE_HREF}
              className={cn(
                buttonVariants({ variant: "outline" }),
                // Its own text colour at the card's speed. Inherited, it would
                // fade only after the card's text had.
                "mt-auto self-start text-foreground duration-200",
              )}
            >
              Invite members
            </Link>
          </CardContent>
        </Card>
      </div>
    </DashboardSection>
  );
}

function RecentActivity({
  data,
  timeZone,
}: {
  data: ICompanyDashboardResponse;
  timeZone?: string;
}) {
  // Nothing to list yet: the section's card holds the getting-started steps.
  if (data.summary.totalContractCount === 0)
    return (
      <div className="flex flex-col items-center gap-3 py-8 text-center">
        <span className="grid size-11 place-items-center rounded-2xl bg-muted text-muted-foreground">
          <RiFileTextLine className="size-5" aria-hidden="true" />
        </span>
        <CardTitle>
          <h3>No contracts yet</h3>
        </CardTitle>
        <p className="max-w-md text-sm leading-6 text-muted-foreground">
          Once you create a contract, its status, parties and updates show here
          and in every department workspace.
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
    );
  return (
    <Card className={LIST_CARD}>
      <CardHeader className="border-b">
        <CardTitle>
          <h3>Recent activity</h3>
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
  if (data.summary.totalContractCount === 0) return null;
  return (
    <Card className={LIST_CARD}>
      {/* A rule under the heading, like Recent activity beside it. */}
      <CardHeader className="border-b">
        <CardTitle>
          <h3>Contracts ending soon</h3>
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
