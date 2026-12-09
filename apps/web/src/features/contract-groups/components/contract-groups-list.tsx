"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { DEFAULT_PAGE_LIMIT } from "@contractflow/contracts-schema";
import { Button } from "@workspace/ui/components/button";
import { DropdownMenuItem } from "@workspace/ui/components/dropdown-menu";
import { ConfirmDialog } from "@/components/confirm-dialog/confirm-dialog";
import {
  DataTable,
  DataTableEmpty,
  DataTableRowActions,
  type DataTableColumn,
} from "@/components/data-table/data-table";
import { ListCard } from "@/components/data-table/list-card";
import { PageHeader } from "@/components/page-header/page-header";
import { getApiErrorMessage } from "@/lib/apiError";
import { notifySuccess } from "@/lib/notify";
import {
  useDeleteContractGroupMutation,
  useGetContractGroupsQuery,
  type ContractGroup,
} from "@/services/contractGroupsApi";
import { contractGroupHref } from "../contract-group-paths";
import { ContractGroupDialog } from "./contract-group-dialog";

const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

/**
 * The company's contract groups. Every member sees them; only Company
 * Administrators create, edit or delete them. Counts cover only the
 * contracts the reader may see.
 */
export function ContractGroupsList({
  companyId,
  canManage,
}: {
  companyId: string;
  canManage: boolean;
}) {
  const router = useRouter();
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(DEFAULT_PAGE_LIMIT);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<ContractGroup | null>(null);
  const [deleting, setDeleting] = useState<ContractGroup | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const { currentData, error, isFetching, isLoading, refetch } =
    useGetContractGroupsQuery({ companyId, page, limit });
  const [deleteGroup, deleteState] = useDeleteContractGroupMutation();

  const columns: ReadonlyArray<DataTableColumn<ContractGroup>> = [
    {
      id: "name",
      header: "Group",
      wrap: true,
      cell: (group) => <GroupName group={group} canOpen={canManage} />,
    },
    {
      id: "description",
      header: "Description",
      wrap: true,
      hideBelow: "md",
      cell: (group) => (
        <span className="text-muted-foreground">
          {group.description ?? "—"}
        </span>
      ),
    },
    {
      id: "contracts",
      header: "Contracts",
      numeric: true,
      cell: (group) => group.contractCount,
    },
  ];

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteError("");
    try {
      await deleteGroup({ companyId, groupId: deleting.id }).unwrap();
      notifySuccess(
        "Group deleted",
        `${deleting.name} is gone. Its contracts are now ungrouped.`,
      );
      setDeleting(null);
    } catch (failure) {
      setDeleteError(
        getApiErrorMessage(failure, "Unable to delete the group."),
      );
    }
  }

  const groups = currentData?.data ?? [];
  return (
    <div className="space-y-4">
      <PageHeader title="Contract Groups" />

      <ListCard
        title="Your company’s groups"
        description="Group the contracts your company is a party to, by project, site or client, and see each group’s totals. Only your company sees its groups."
        action={
          canManage ? (
            <Button type="button" onClick={() => setCreating(true)}>
              New Group
            </Button>
          ) : null
        }
      >
        <DataTable
          label="Contract groups"
          columns={columns}
          rows={groups}
          getRowKey={(group) => group.id}
          isLoading={isLoading || (isFetching && !currentData)}
          loadingLabel="Loading contract groups…"
          skeletonRows={3}
          error={
            error
              ? getApiErrorMessage(error, "Unable to load contract groups.")
              : null
          }
          onRetry={() => void refetch()}
          rowActions={
            canManage
              ? (group) => (
                  <DataTableRowActions label={`Actions for ${group.name}`}>
                    <DropdownMenuItem onClick={() => setEditing(group)}>
                      Edit
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      variant="destructive"
                      onClick={() => {
                        setDeleteError("");
                        setDeleting(group);
                      }}
                    >
                      Delete
                    </DropdownMenuItem>
                  </DataTableRowActions>
                )
              : undefined
          }
          renderCard={(group) => (
            <>
              <div className="flex items-start justify-between gap-3">
                <GroupName group={group} canOpen={canManage} />
                <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
                  {plural(group.contractCount, "contract", "contracts")}
                </span>
              </div>
              {group.description ? (
                <p className="text-sm break-words text-muted-foreground">
                  {group.description}
                </p>
              ) : null}
            </>
          )}
          empty={
            <DataTableEmpty
              title="No contract groups yet"
              description={
                canManage
                  ? "Create a group, then add contracts to it from each contract’s overview."
                  : "A Company Administrator can group your company’s contracts."
              }
              action={
                canManage ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setCreating(true)}
                  >
                    New Group
                  </Button>
                ) : null
              }
            />
          }
          pagination={
            currentData
              ? {
                  meta: currentData.meta,
                  itemLabel: "groups",
                  isFetching,
                  onPageChange: setPage,
                  onPageSizeChange: (next) => {
                    setLimit(next);
                    setPage(1);
                  },
                }
              : undefined
          }
        />
      </ListCard>

      <ContractGroupDialog
        companyId={companyId}
        open={creating}
        onOpenChange={setCreating}
        onCreated={(group) => router.push(contractGroupHref(group.id))}
      />
      <ContractGroupDialog
        companyId={companyId}
        group={editing ?? undefined}
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      />
      <ConfirmDialog
        open={deleting !== null}
        title="Delete this group?"
        description={
          deleting
            ? `${deleting.name} will be deleted. Its contracts stay as they are and become ungrouped.`
            : ""
        }
        confirmLabel="Delete group"
        pendingLabel="Deleting…"
        isPending={deleteState.isLoading}
        error={deleting ? deleteError : undefined}
        destructive
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

/**
 * A group's name; a link to its overview for Company Administrators, who
 * alone may open it (the API refuses everyone else).
 */
function GroupName({
  group,
  canOpen,
}: {
  group: Pick<ContractGroup, "id" | "name">;
  canOpen: boolean;
}) {
  if (!canOpen) {
    return <span className="font-medium break-words">{group.name}</span>;
  }
  return (
    <Link
      href={contractGroupHref(group.id)}
      className="font-medium break-words text-primary underline-offset-4 hover:underline"
    >
      {group.name}
    </Link>
  );
}
