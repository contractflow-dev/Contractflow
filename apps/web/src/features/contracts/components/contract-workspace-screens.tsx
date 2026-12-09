"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { RiArrowRightLine, RiShieldUserLine } from "@remixicon/react";
import {
  contractRoleLabel,
  type AssignableContractWorkspace,
  type ContractWorkspaceAccess,
} from "@contractflow/contracts-schema";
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
import { StatusBadge } from "@/components/status-badge/status-badge";
import { getApiErrorMessage, getApiErrorStatus } from "@/lib/apiError";
import {
  useGetContractByIdQuery,
  useGetContractWorkspaceAccessQuery,
  useGetContractWorkspaceQuery,
} from "@/services/contractApi";
import { useContractSectionAccess } from "../_hooks/use-contract-section-access";
import {
  CONTRACT_SECTIONS,
  CONTRACT_UNAVAILABLE_TEXT,
  contractSectionHref,
  isRestrictedContractSection,
} from "../contract-sections";
import {
  contractWorkspaceHref,
  workspaceMeta,
  type ContractWorkspaceView as WorkspaceView,
} from "../contract-workspaces";
import { ContractRoleAssignmentManagement } from "./contract-role-assignment-management";
import { MilestoneDetail } from "../project/milestone-detail";
import { ProjectVariations } from "../project/project-variations";
import { ProjectDailyLogs } from "../project/project-daily-logs";
import { DailyLogDetail } from "../project/daily-log-detail";
import { VariationDetail } from "../project/variation-detail";
import { ProjectActivity } from "../project/project-activity";
import { ProjectMilestones } from "../project/project-milestones";
import { ProjectOverview } from "../project/project-overview";
import { ProjectReviews } from "../project/project-reviews";
import { projectRoleNames, projectPermissions } from "../project/project-rules";
import { ProjectStages } from "../project/project-stages";
import type { ProjectContext } from "../project/project-ui";
import { FinanceInvoices } from "../finance/finance-invoices";
import { FinancePayments } from "../finance/finance-payments";
import { HseIncidents } from "../hse/hse-incidents";
import { HseCorrectiveActions, HseSummaryCard } from "../hse/hse-overview";
import { IncidentDetail } from "../hse/incident-detail";
import { HseInspections } from "../hse/hse-inspections";
import { InspectionDetail } from "../hse/inspection-detail";
import {
  incidentPermissions,
  type IncidentContext,
} from "../hse/incident-rules";
import { FinanceSummaryCard } from "../finance/finance-summary";
import { InvoiceDetail } from "../finance/invoice-detail";
import {
  financePermissions,
  type FinanceContext,
} from "../finance/invoice-rules";

/**
 * A contract's Project, HSE or Finance workspace: the contract it belongs to
 * and the view. The contract's navigation in the shell lists the workspaces
 * and their pages. Everything shown comes from the API; the workspace is opened
 * only when `GET /contract/workspaces/:workspace` allows it (the API refuses
 * members without a role there, Company Administrators included).
 */
export function ContractWorkspace({
  companyId,
  contractId,
  workspace,
  view,
  milestoneId,
  variationId,
  logId,
  invoiceId,
  incidentId,
  inspectionId,
  viewer,
}: {
  companyId: string;
  contractId: string;
  workspace: AssignableContractWorkspace;
  view: WorkspaceView;
  /** One milestone's page (Project workspace). */
  milestoneId?: string;
  /** One variation's page (Project workspace). */
  variationId?: string;
  /** One daily log's page (Project workspace). */
  logId?: string;
  /** One invoice's page (Finance workspace). */
  invoiceId?: string;
  /** One incident's page (HSE or Project workspace). */
  incidentId?: string;
  /** One inspection's page (HSE workspace). */
  inspectionId?: string;
  /** The signed-in member's company membership, to mark their own records. */
  viewer?: { membershipId: string; companyName: string };
}) {
  const query = { companyId, contractId };
  const contract = useGetContractByIdQuery(query);
  const access = useGetContractWorkspaceAccessQuery(query);
  const current = useGetContractWorkspaceQuery({ ...query, workspace });
  const meta = workspaceMeta(workspace);
  const detail = contract.currentData;

  if (contract.isLoading || current.isLoading) {
    return (
      <div role="status" aria-label="Loading workspace" className="space-y-4">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (contract.error || !detail) {
    const notFound = getApiErrorStatus(contract.error) === 404;
    return (
      <WorkspaceProblem
        title={
          notFound
            ? "Contract was not found"
            : "This contract could not be loaded"
        }
        text={
          notFound
            ? CONTRACT_UNAVAILABLE_TEXT
            : getApiErrorMessage(contract.error, "Try again in a moment.")
        }
        // Retrying can't make a contract the API hides from you appear.
        action={
          notFound ? undefined : (
            <Button
              type="button"
              variant="outline"
              onClick={() => void contract.refetch()}
            >
              Retry
            </Button>
          )
        }
      />
    );
  }

  const entered = current.currentData;
  const status = getApiErrorStatus(current.error);
  const project: ProjectContext | null =
    entered && workspace === "project"
      ? {
          companyId,
          contractId,
          contract: detail.contract,
          viewerMembershipId: viewer?.membershipId,
          permissions: projectPermissions({
            roles: entered.roles,
            partyType: detail.membership.partyType,
            contractStatus: detail.contract.status,
            archived: Boolean(detail.contract.deletedAt),
            hasLifecycle: Boolean(detail.contract.lifecycleTemplateVersionId),
          }),
        }
      : null;
  const finance: FinanceContext | null =
    entered && workspace === "finance"
      ? {
          companyId,
          contractId,
          contract: detail.contract,
          viewerMembershipId: viewer?.membershipId,
          permissions: financePermissions({
            roles: entered.roles,
            partyType: detail.membership.partyType,
            contractStatus: detail.contract.status,
            archived: Boolean(detail.contract.deletedAt),
          }),
        }
      : null;
  const incidents: IncidentContext | null =
    entered && (workspace === "hse" || workspace === "project")
      ? {
          companyId,
          contractId,
          contract: detail.contract,
          workspace,
          viewerMembershipId: viewer?.membershipId,
          permissions: incidentPermissions({
            roles: entered.roles,
            partyType: detail.membership.partyType,
            contractStatus: detail.contract.status,
            archived: Boolean(detail.contract.deletedAt),
          }),
        }
      : null;
  const enterable = (access.currentData?.workspaces ?? []).filter(
    (entry) => entry.hasAccess,
  );

  return (
    <div className="space-y-4">
      <div>
        <Link
          className="text-sm text-primary underline-offset-4 hover:underline"
          href={contractSectionHref(contractId, "overview")}
        >
          Back to contract
        </Link>
        <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm break-words text-muted-foreground">
              {detail.contract.referenceNumber} · {detail.contract.title}
            </p>
            <h1 className="mt-1 type-page-title">{meta.label} workspace</h1>
          </div>
          <StatusBadge status={detail.contract.status} />
        </div>
      </div>

      {entered ? (
        <>
          {incidents && view === "incidents" ? (
            incidentId ? (
              <IncidentDetail incidents={incidents} incidentId={incidentId} />
            ) : (
              <HseIncidents incidents={incidents} />
            )
          ) : incidents && workspace === "hse" && view === "inspections" ? (
            inspectionId ? (
              <InspectionDetail
                incidents={incidents}
                inspectionId={inspectionId}
              />
            ) : (
              <HseInspections incidents={incidents} />
            )
          ) : incidents &&
            workspace === "hse" &&
            view === "corrective-actions" ? (
            <HseCorrectiveActions incidents={incidents} />
          ) : project && view !== "overview" && view !== "team" ? (
            view === "milestones" && milestoneId ? (
              <MilestoneDetail project={project} milestoneId={milestoneId} />
            ) : view === "variations" && variationId ? (
              <VariationDetail project={project} variationId={variationId} />
            ) : view === "variations" ? (
              <ProjectVariations project={project} />
            ) : view === "daily-logs" && logId ? (
              <DailyLogDetail project={project} logId={logId} />
            ) : view === "daily-logs" ? (
              <ProjectDailyLogs project={project} />
            ) : view === "stages" ? (
              <ProjectStages project={project} />
            ) : view === "milestones" ? (
              <ProjectMilestones project={project} />
            ) : view === "reviews" ? (
              project.permissions.isPlanner ? (
                <ProjectReviews project={project} />
              ) : (
                <WorkspaceProblem
                  title={`Reviews are for the ${projectRoleNames(detail.contract).planner}`}
                  text={`The ${projectRoleNames(detail.contract).planner} decides on milestone submissions. You can follow each milestone's status and history under Milestones.`}
                />
              )
            ) : (
              <ProjectActivity
                companyId={companyId}
                contractId={contractId}
                viewer={viewer}
              />
            )
          ) : finance && view === "invoices" ? (
            invoiceId ? (
              <InvoiceDetail finance={finance} invoiceId={invoiceId} />
            ) : (
              <FinanceInvoices finance={finance} />
            )
          ) : finance && view === "payments" ? (
            <FinancePayments finance={finance} />
          ) : view !== "overview" && view !== "team" ? (
            <WorkspaceProblem
              title={`This screen belongs to the ${view === "invoices" || view === "payments" ? "Finance" : view === "corrective-actions" || view === "inspections" ? "HSE" : "Project"} workspace`}
              text={`The ${meta.label} workspace has no such screen.`}
            />
          ) : view === "team" ? (
            entered.canManageTeam ? (
              <ContractRoleAssignmentManagement
                companyId={companyId}
                contractId={contractId}
                contractLabel={`${detail.contract.referenceNumber} · ${detail.contract.title}`}
                fixedWorkspace={workspace}
                isSubcontract={Boolean(detail.contract.parentContractId)}
              />
            ) : (
              <WorkspaceProblem
                title="Team management is for Workspace Admins"
                text={`Your ${meta.label} workspace administrator manages who is on this team.`}
              />
            )
          ) : (
            <div className="space-y-4">
              {project ? <ProjectOverview project={project} /> : null}
              {finance ? <FinanceSummaryCard finance={finance} /> : null}
              {incidents && workspace === "hse" ? (
                <HseSummaryCard incidents={incidents} />
              ) : null}
              <WorkspaceOverview
                companyId={companyId}
                contractId={contractId}
                access={entered}
                contractDeleted={Boolean(detail.contract.deletedAt)}
              />
            </div>
          )}
        </>
      ) : status === 403 ? (
        <WorkspaceProblem
          title={`You don't have access to the ${meta.label} workspace`}
          text={
            enterable.length
              ? `Entering it needs a ${meta.label} role on this contract. The workspaces you can use are in this contract's navigation.`
              : `Entering it needs a ${meta.label} role on this contract. A Company Administrator, or the workspace's administrator, can assign one.`
          }
        />
      ) : status === 404 ? (
        <WorkspaceProblem
          title={`This contract has no ${meta.label} workspace`}
          text="A Company Administrator can add workspaces to the contract."
        />
      ) : (
        <WorkspaceProblem
          title="The workspace could not be loaded"
          text={getApiErrorMessage(current.error, "Try again in a moment.")}
          action={
            <Button
              type="button"
              variant="outline"
              onClick={() => void current.refetch()}
            >
              Retry
            </Button>
          }
        />
      )}
    </div>
  );
}

function WorkspaceProblem({
  title,
  text,
  action,
}: {
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
        <CardDescription>{text}</CardDescription>
      </CardHeader>
      {action ? <CardContent>{action}</CardContent> : null}
    </Card>
  );
}

/**
 * A workspace's landing screen: what it is for, the member's own role, the
 * contract sections that already hold its records, and what is planned.
 * Nothing here is invented: roles come from the API, sections are existing
 * pages, and planned items are labelled as not yet available.
 */
function WorkspaceOverview({
  companyId,
  contractId,
  access,
  contractDeleted,
}: {
  companyId: string;
  contractId: string;
  access: ContractWorkspaceAccess;
  contractDeleted: boolean;
}) {
  const meta = workspaceMeta(access.workspace);
  const contract = useGetContractByIdQuery({ companyId, contractId });
  const sectionAccess = useContractSectionAccess({
    companyId,
    contractId,
    contract: contract.currentData?.contract,
  });
  const sections = meta.sections.filter(
    (section) =>
      !isRestrictedContractSection(section) || sectionAccess[section] === true,
  );

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>About this workspace</h2>
            </CardTitle>
            <CardDescription>{meta.purpose}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <h3 className="type-subsection-title">Available now</h3>
            {sections.length ? (
              <ul className="divide-y rounded-2xl border">
                {sections.map((section) => (
                  <li key={section}>
                    <Link
                      href={contractSectionHref(contractId, section)}
                      className="flex min-h-11 items-center justify-between gap-3 rounded-2xl px-4 py-2 text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/30"
                    >
                      <span>
                        {
                          CONTRACT_SECTIONS.find(({ id }) => id === section)
                            ?.label
                        }
                        <span className="sr-only"> (contract section)</span>
                      </span>
                      <RiArrowRightLine
                        className="size-4 text-muted-foreground"
                        aria-hidden="true"
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                No contract sections are open to you yet.
              </p>
            )}
          </CardContent>
        </Card>

        {/* Shown only while something is still to come. */}
        {meta.planned.length ? (
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Coming to this workspace</h2>
              </CardTitle>
              <CardDescription>
                These are planned and not available yet.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2">
                {meta.planned.map((item) => (
                  <li
                    key={item}
                    className="flex flex-wrap items-center justify-between gap-2 text-sm"
                  >
                    <span className="min-w-0 break-words">{item}</span>
                    <Badge variant="outline" className="font-normal">
                      Planned
                    </Badge>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ) : null}
      </div>

      <Card className="self-start">
        <CardHeader>
          <CardTitle>
            <h2>Your access</h2>
          </CardTitle>
          <CardDescription>
            Granted by your contract role, not by company rights.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div className="space-y-1.5">
            <p className="text-muted-foreground">
              {access.roles.length === 1 ? "Your role" : "Your roles"}
            </p>
            <ul className="flex flex-wrap gap-2">
              {access.roles.map((role) => (
                <li key={role}>
                  <Badge variant="secondary">
                    {contractRoleLabel(
                      role,
                      Boolean(contract.currentData?.contract.parentContractId),
                    )}
                  </Badge>
                </li>
              ))}
            </ul>
          </div>
          {access.isWorkspaceAdmin ? (
            <p className="flex items-center gap-2">
              <RiShieldUserLine
                className="size-4 text-primary"
                aria-hidden="true"
              />
              Workspace Admin
            </p>
          ) : null}
          {access.canManageTeam ? (
            <Link
              href={contractWorkspaceHref(contractId, access.workspace, "team")}
              className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline"
            >
              Manage the {meta.label} team
              <RiArrowRightLine className="size-3.5" aria-hidden="true" />
            </Link>
          ) : (
            <p className="text-muted-foreground">
              Your workspace administrator manages who is on this team.
            </p>
          )}
          {contractDeleted ? (
            <Alert>
              <AlertDescription>This contract is archived.</AlertDescription>
            </Alert>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * The workspaces entry on a contract's Overview: links to the workspaces
 * the member holds a role in, or why there are none. The API decides access
 * again when a workspace is opened.
 */
export function ContractWorkspacesCard({
  companyId,
  contractId,
  canAssignRoles,
  isSubcontract = false,
}: {
  companyId: string;
  contractId: string;
  /** The contract is a subcontract (for the roles' names). */
  isSubcontract?: boolean;
  /** The viewer can use the Roles section (to suggest it when empty). */
  canAssignRoles?: boolean;
}) {
  const access = useGetContractWorkspaceAccessQuery({ companyId, contractId });
  const data = access.currentData;
  const enterable = (data?.workspaces ?? []).filter((entry) => entry.hasAccess);

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Your workspaces</h2>
        </CardTitle>
        <CardDescription>
          Project, HSE and Finance workspaces open to people with a role in them
          on this contract.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {access.isLoading ? (
          <div
            role="status"
            aria-label="Loading your workspaces"
            className="space-y-2"
          >
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
          </div>
        ) : access.error ? (
          <Alert variant="destructive">
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
              <span>
                {getApiErrorMessage(
                  access.error,
                  "Unable to load your workspaces.",
                )}
              </span>
              <Button
                type="button"
                variant="outline"
                onClick={() => void access.refetch()}
              >
                Retry
              </Button>
            </AlertDescription>
          </Alert>
        ) : enterable.length ? (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {enterable.map((entry) => (
              <li key={entry.workspace}>
                <Link
                  href={contractWorkspaceHref(contractId, entry.workspace)}
                  className="flex h-full flex-col gap-1 rounded-2xl border bg-card p-4 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/30"
                >
                  <span className="flex items-center justify-between gap-2 font-medium">
                    {workspaceMeta(entry.workspace).label} workspace
                    <RiArrowRightLine
                      className="size-4 text-muted-foreground"
                      aria-hidden="true"
                    />
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {entry.roles
                      .map((role) => contractRoleLabel(role, isSubcontract))
                      .join(", ")}
                    {entry.isWorkspaceAdmin ? " · Workspace Admin" : ""}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            {(data?.workspaces.length ?? 0) === 0
              ? "This contract has no workspaces yet."
              : `You don't hold a role in this contract's ${listWorkspaces(data?.workspaces ?? [])} workspace${(data?.workspaces.length ?? 0) > 1 ? "s" : ""}.`}{" "}
            {canAssignRoles
              ? "As a Company Administrator you can view this contract's details, parties and history, but workspaces, activity and documents need a contract role. You can assign roles, including your own, in the Roles section."
              : "A Company Administrator or a workspace administrator can assign you one."}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function listWorkspaces(entries: ContractWorkspaceAccess[]): string {
  const labels = entries.map((entry) => workspaceMeta(entry.workspace).label);
  return labels.length > 1
    ? `${labels.slice(0, -1).join(", ")} or ${labels[labels.length - 1]}`
    : (labels[0] ?? "");
}
