"use client";

import Link from "next/link";
import { useState } from "react";
import {
  RiAddLine,
  RiArrowRightLine,
  RiDeleteBinLine,
  RiLockLine,
} from "@remixicon/react";
import type {
  AssignableContractWorkspace,
  ContractWorkspaceAccess,
} from "@contractflow/contracts-schema";
import { Alert, AlertDescription } from "@workspace/ui/components/alert";
import { buttonVariants } from "@workspace/ui/components/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardTitle,
} from "@workspace/ui/components/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import { Skeleton } from "@workspace/ui/components/skeleton";
import {
  DataTableError,
  DataTableRowActions,
} from "@/components/data-table/data-table";
import { getApiErrorMessage } from "@/lib/apiError";
import { notifySuccess } from "@/lib/notify";
import { cn } from "@/lib/utils";
import {
  useAddContractWorkspaceMutation,
  useGetContractLifecyclePermissionsQuery,
  useGetContractWorkspaceAccessQuery,
  useGetContractWorkspacesQuery,
} from "@/services/contractApi";
import { contractSectionHref } from "../contract-sections";
import {
  CONTRACT_WORKSPACES,
  contractWorkspaceHref,
  workspaceMeta,
} from "../contract-workspaces";
import { RemoveWorkspaceDialog } from "./contract-workspace-management";
import { WorkspaceIcon } from "./workspace-icon";

type WorkspaceMeta = (typeof CONTRACT_WORKSPACES)[number];

/** The outline of a workspace the viewer can open, in its own colour. */
const OUTLINE: Record<AssignableContractWorkspace, string> = {
  project: "ring-dept-client-pm/40 dark:ring-dept-client-pm/40",
  hse: "ring-dept-hse/40 dark:ring-dept-hse/40",
  finance: "ring-dept-finance/40 dark:ring-dept-finance/40",
};

/** A card's one link: full width and 44px tall. */
const CARD_LINK = cn(
  buttonVariants({ variant: "outline", size: "lg" }),
  "justify-between",
);

/**
 * The contract's workspaces, each once: open it, or see why not. The
 * contract's managing Company Administrator also adds and removes them. A
 * workspace is configuration only: people need a contract role to enter it,
 * and adding one gives nobody access. The API decides access again when a
 * workspace is opened.
 */
export function ContractWorkspaceCards({
  companyId,
  contractId,
  contractReference,
  archived,
  canAssignRoles,
}: {
  companyId: string;
  contractId: string;
  contractReference: string;
  /** Archiving revoked every role: nobody can enter a workspace. */
  archived: boolean;
  /** The viewer can use the Roles section. */
  canAssignRoles: boolean;
}) {
  const query = { companyId, contractId };
  const workspaces = useGetContractWorkspacesQuery(query);
  const access = useGetContractWorkspaceAccessQuery(query, { skip: archived });
  const permissions = useGetContractLifecyclePermissionsQuery(query);
  const canManage = !archived && permissions.currentData?.canManage === true;
  const [toRemove, setToRemove] = useState<AssignableContractWorkspace | null>(
    null,
  );
  const [addWorkspace, addState] = useAddContractWorkspaceMutation();

  const ids = workspaces.currentData;
  const accessTo = (id: AssignableContractWorkspace) =>
    access.currentData?.workspaces.find(({ workspace }) => workspace === id);
  const shown = CONTRACT_WORKSPACES.filter(({ id }) => ids?.includes(id));
  // Those the viewer can open come first.
  const ordered = [
    ...shown.filter(({ id }) => accessTo(id)?.hasAccess),
    ...shown.filter(({ id }) => !accessTo(id)?.hasAccess),
  ];
  const addable = ids
    ? CONTRACT_WORKSPACES.filter(({ id }) => !ids.includes(id))
    : [];

  async function add(workspace: AssignableContractWorkspace) {
    try {
      await addWorkspace({ ...query, workspace }).unwrap();
      notifySuccess(
        `${workspaceMeta(workspace).label} workspace added`,
        "Nobody has access yet: assign contract roles to give people access.",
      );
    } catch {
      // Shown above the cards through `addState.error`.
    }
  }

  return (
    <section aria-labelledby="contract-workspaces-heading">
      <div className="mb-2 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div>
          <h2 id="contract-workspaces-heading" className="type-section-title">
            Workspaces
          </h2>
          <p className="text-sm text-muted-foreground">
            {archived
              ? "Nobody can open a workspace while the contract is archived."
              : "People need a role in a workspace to open it."}
          </p>
        </div>
        {canManage && addable.length ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              type="button"
              disabled={addState.isLoading}
              aria-busy={addState.isLoading || undefined}
              className={cn(buttonVariants({ variant: "outline" }), "bg-card")}
            >
              <RiAddLine aria-hidden="true" data-icon="inline-start" />
              {addState.isLoading ? "Adding…" : "Add workspace"}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto min-w-56">
              {addable.map(({ id, label }) => (
                <DropdownMenuItem key={id} onClick={() => void add(id)}>
                  <WorkspaceIcon workspace={id} />
                  {label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>

      <div className="space-y-4">
        {addState.error ? (
          <Alert variant="destructive" role="alert">
            <AlertDescription>
              {getApiErrorMessage(
                addState.error,
                "The workspace couldn't be added.",
              )}
            </AlertDescription>
          </Alert>
        ) : null}
        {access.error ? (
          <DataTableError
            message={getApiErrorMessage(
              access.error,
              "Unable to check which workspaces you can open.",
            )}
            onRetry={() => void access.refetch()}
          />
        ) : null}
        {workspaces.error ? (
          <DataTableError
            message={getApiErrorMessage(
              workspaces.error,
              "Unable to load contract workspaces.",
            )}
            onRetry={() => void workspaces.refetch()}
          />
        ) : !ids ? (
          <div
            role="status"
            aria-label="Loading contract workspaces"
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
          >
            {CONTRACT_WORKSPACES.map(({ id }) => (
              <Skeleton key={id} className="h-44 rounded-3xl" />
            ))}
          </div>
        ) : ordered.length ? (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {ordered.map((workspace) => (
              <li key={workspace.id}>
                <WorkspaceCard
                  contractId={contractId}
                  workspace={workspace}
                  access={accessTo(workspace.id)}
                  checking={!archived && access.isLoading}
                  canAssignRoles={canAssignRoles}
                  onRemove={
                    canManage ? () => setToRemove(workspace.id) : undefined
                  }
                />
              </li>
            ))}
          </ul>
        ) : (
          <Card>
            <CardContent className="text-sm text-muted-foreground">
              This contract has no workspaces yet.
              {canManage ? " Add one to start using it." : ""}
            </CardContent>
          </Card>
        )}
      </div>

      {toRemove ? (
        <RemoveWorkspaceDialog
          companyId={companyId}
          contractId={contractId}
          contractReference={contractReference}
          workspace={toRemove}
          onClose={() => setToRemove(null)}
        />
      ) : null}
    </section>
  );
}

function WorkspaceCard({
  contractId,
  workspace,
  access,
  checking,
  canAssignRoles,
  onRemove,
}: {
  contractId: string;
  workspace: WorkspaceMeta;
  /** The viewer's access; undefined while unknown, and on archived contracts. */
  access: ContractWorkspaceAccess | undefined;
  checking: boolean;
  canAssignRoles: boolean;
  /** Only for those who manage the contract. */
  onRemove?: () => void;
}) {
  const { id, label, summary } = workspace;
  return (
    <Card size="sm" className={cn("h-full", access?.hasAccess && OUTLINE[id])}>
      <CardContent className="flex flex-1 flex-col gap-3">
        <div className="flex items-center gap-3">
          <WorkspaceIcon workspace={id} tile className="size-9" />
          <CardTitle className="min-w-0 flex-1">
            <h3>{label}</h3>
          </CardTitle>
          {onRemove ? (
            <DataTableRowActions label={`Actions for the ${label} workspace`}>
              <DropdownMenuItem variant="destructive" onClick={onRemove}>
                <RiDeleteBinLine aria-hidden="true" />
                Remove workspace
              </DropdownMenuItem>
            </DataTableRowActions>
          ) : null}
        </div>
        <p className="text-sm text-muted-foreground">{summary}</p>
      </CardContent>
      {checking ? (
        <CardFooter
          className="border-t"
          role="status"
          aria-label={`Checking your ${label} access`}
        >
          <Skeleton className="h-11 w-full" />
        </CardFooter>
      ) : access ? (
        <CardFooter className="flex-col items-stretch gap-3 border-t">
          <div className="text-sm">
            <p className="text-xs text-muted-foreground">
              Your role{access.roles.length > 1 ? "s" : ""}
            </p>
            {access.hasAccess ? (
              <p className="font-medium break-words">
                {access.roles.join(", ")}
                {access.isWorkspaceAdmin ? " · Workspace Admin" : ""}
              </p>
            ) : (
              <p className="flex items-center gap-1.5 text-muted-foreground">
                <RiLockLine aria-hidden="true" className="size-4 shrink-0" />
                None yet
              </p>
            )}
          </div>
          {access.hasAccess ? (
            <Link
              href={contractWorkspaceHref(contractId, id)}
              aria-label={`Open workspace: ${label}`}
              className={CARD_LINK}
            >
              Open workspace
              <RiArrowRightLine aria-hidden="true" />
            </Link>
          ) : canAssignRoles ? (
            <Link
              href={contractSectionHref(contractId, "roles")}
              aria-label={`Assign a role: ${label}`}
              className={CARD_LINK}
            >
              Assign a role
              <RiArrowRightLine aria-hidden="true" />
            </Link>
          ) : (
            // As tall as the link, so the cards line up.
            <p className="flex min-h-11 items-center text-xs leading-5 text-muted-foreground">
              Ask a Company Administrator or a workspace administrator for one.
            </p>
          )}
        </CardFooter>
      ) : null}
    </Card>
  );
}
