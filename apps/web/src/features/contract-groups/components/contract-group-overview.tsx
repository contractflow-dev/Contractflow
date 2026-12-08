"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { DEFAULT_PAGE_LIMIT, EPartyType } from "@contractflow/contracts-schema";
import { Alert, AlertDescription } from "@workspace/ui/components/alert";
import { Button } from "@workspace/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { ConfirmDialog } from "@/components/confirm-dialog/confirm-dialog";
import {
  DataTable,
  DataTableEmpty,
  type DataTableColumn,
} from "@/components/data-table/data-table";
import { ListCard } from "@/components/data-table/list-card";
import { PageHeader } from "@/components/page-header/page-header";
import { StatusBadge } from "@/components/status-badge/status-badge";
import { getApiErrorMessage, getApiErrorStatus } from "@/lib/apiError";
import { formatMoneyMinor, humanizeEnumValue } from "@/lib/format";
import { notifySuccess } from "@/lib/notify";
import {
  useDeleteContractGroupMutation,
  useGetContractGroupContractsQuery,
  useGetContractGroupOverviewQuery,
  type ContractGroupContract,
  type ContractGroupCurrencyTotals,
  type ContractGroupFinancials,
} from "@/services/contractGroupsApi";
import { contractSectionHref } from "@/features/contracts/contract-sections";
import { CONTRACT_GROUPS_PATH } from "../contract-group-paths";
import type { BatchContract } from "../assign-in-batches";
import { AddContractsDialog } from "./add-contracts-dialog";
import { AddToGroupDialog } from "./add-to-group-dialog";
import { ContractGroupDialog } from "./contract-group-dialog";

/** How the company's side of a contract reads. */
export const SIDE_LABEL: Record<EPartyType, string> = {
  [EPartyType.AWARDING]: "You award",
  [EPartyType.AWARDED]: "Awarded to you",
};

/**
 * One group: its financial totals per currency, with what the company pays out kept
 * apart from what it receives, then its contracts. Everything covers only
 * the contracts the reader may see; the API decides which.
 */
export function ContractGroupOverview({
  companyId,
  groupId,
  canManage,
}: {
  companyId: string;
  groupId: string;
  canManage: boolean;
}) {
  const router = useRouter();
  // Only Company Administrators may open a group's overview; nothing is
  // fetched for anyone else.
  const overview = useGetContractGroupOverviewQuery(
    { companyId, groupId },
    { skip: !canManage },
  );
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [deleteGroup, deleteState] = useDeleteContractGroupMutation();
  const data = overview.currentData;

  const back = (
    <Link
      className="text-sm text-primary underline-offset-4 hover:underline"
      href={CONTRACT_GROUPS_PATH}
    >
      Back to groups
    </Link>
  );

  if (!canManage) {
    return (
      <div className="space-y-6">
        {back}
        <Alert>
          <AlertDescription>
            Only Company Administrators can view a group’s overview and
            contracts. You can open each contract you hold a role on from the
            contract register.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  if (overview.isLoading || (overview.isFetching && !data)) {
    return (
      <div className="space-y-6">
        {back}
        <div role="status" aria-label="Loading the group" className="space-y-4">
          <Skeleton className="h-9 w-1/2" />
          <Skeleton className="h-40" />
          <span className="sr-only">Loading the group…</span>
        </div>
      </div>
    );
  }
  if (overview.error || !data) {
    const missing = getApiErrorStatus(overview.error) === 404;
    return (
      <div className="space-y-6">
        {back}
        <Alert variant="destructive">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span>
              {missing
                ? "This group doesn’t exist, or it belongs to another company."
                : getApiErrorMessage(
                    overview.error,
                    "Unable to load the group.",
                  )}
            </span>
            {missing ? null : (
              <Button
                type="button"
                variant="outline"
                onClick={() => void overview.refetch()}
              >
                Retry
              </Button>
            )}
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  async function confirmDelete() {
    setDeleteError("");
    try {
      await deleteGroup({ companyId, groupId }).unwrap();
      notifySuccess(
        "Group deleted",
        `${data?.group.name ?? "The group"} is gone. Its contracts are now ungrouped.`,
      );
      router.push(CONTRACT_GROUPS_PATH);
    } catch (failure) {
      setDeleteError(
        getApiErrorMessage(failure, "Unable to delete the group."),
      );
    }
  }

  const { group, statusCounts, totals } = data;
  return (
    <div className="space-y-6">
      <div className="space-y-4">
        {back}
        <PageHeader
          title={group.name}
          description={group.description ?? undefined}
          actions={
            canManage ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditing(true)}
                >
                  Edit
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setDeleteError("");
                    setDeleting(true);
                  }}
                >
                  Delete
                </Button>
              </div>
            ) : null
          }
        />
      </div>

      <section aria-labelledby="group-financials-heading" className="space-y-4">
        <div>
          <h2 id="group-financials-heading" className="type-section-title">
            Financial summary
          </h2>
          <p className="type-lead">
            {group.contractCount === 0
              ? "No contracts you can see are in this group yet."
              : `Across ${group.contractCount} contract${group.contractCount === 1 ? "" : "s"}${statusSummary(statusCounts)}. Each currency is totalled on its own.`}
          </p>
        </div>
        {totals.length ? (
          totals.map((row) => (
            <CurrencyTotals key={row.currencyCode} row={row} />
          ))
        ) : (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            Add contracts to this group from each contract’s overview to see
            their totals here.
          </p>
        )}
      </section>

      <GroupContracts
        companyId={companyId}
        group={{ id: group.id, name: group.name }}
      />

      <ContractGroupDialog
        companyId={companyId}
        group={group}
        open={editing}
        onOpenChange={setEditing}
      />
      <ConfirmDialog
        open={deleting}
        title="Delete this group?"
        description={`${group.name} will be deleted. Its contracts stay as they are and become ungrouped.`}
        confirmLabel="Delete group"
        pendingLabel="Deleting…"
        isPending={deleteState.isLoading}
        error={deleteError || undefined}
        destructive
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleting(false)}
      />
    </div>
  );
}

function statusSummary(
  counts: ReadonlyArray<{ status: string; count: number }>,
): string {
  if (!counts.length) return "";
  return `: ${counts
    .map(
      ({ status, count }) =>
        `${count} ${humanizeEnumValue(status).toLowerCase()}`,
    )
    .join(", ")}`;
}

const hasFinancials = (side: ContractGroupFinancials) =>
  side.contractCount > 0 ||
  [
    side.invoicedMinor,
    side.approvedMinor,
    side.paidMinor,
    side.outstandingMinor,
  ].some((amount) => amount !== "0");

/** One currency: paid out and received side by side. */
function CurrencyTotals({ row }: { row: ContractGroupCurrencyTotals }) {
  const format = (value: string) => formatMoneyMinor(value, row.currencyCode);
  const sides: Array<{
    key: string;
    title: string;
    paidLabel: string;
    description: string;
    side: ContractGroupFinancials;
  }> = [
    {
      key: "awarding",
      title: "Paid out",
      paidLabel: "Paid out",
      description: "Work your company awarded to others.",
      side: row.awarding,
    },
    {
      key: "awarded",
      title: "Received",
      paidLabel: "Received",
      description: "Work awarded to your company.",
      side: row.awarded,
    },
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h3>{row.currencyCode}</h3>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-6 md:grid-cols-2">
        {sides.map(({ key, title, paidLabel, description, side }) => (
          <section
            key={key}
            aria-label={`${title} in ${row.currencyCode}`}
            className="space-y-3 rounded-xl border p-4"
          >
            <div>
              <h4 className="font-medium">{title}</h4>
              <p className="text-xs text-muted-foreground">{description}</p>
            </div>
            {hasFinancials(side) ? (
              <>
                <div>
                  <p className="text-sm text-muted-foreground">
                    {paidLabel} to date
                  </p>
                  <p className="font-heading text-2xl font-semibold tabular-nums">
                    {format(side.paidMinor)}
                  </p>
                </div>
                <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 text-sm">
                  <Figure label="Approved, not yet received">
                    {format(side.approvedMinor)}
                  </Figure>
                  <Figure label="Outstanding on certified invoices">
                    {format(side.outstandingMinor)}
                  </Figure>
                  <Figure label="Invoiced">{format(side.invoicedMinor)}</Figure>
                  <Figure
                    label={`Contract value (${side.contractCount} contract${side.contractCount === 1 ? "" : "s"})`}
                  >
                    {format(side.contractValueMinor)}
                  </Figure>
                </dl>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                Nothing in {row.currencyCode} on this side.
              </p>
            )}
          </section>
        ))}
      </CardContent>
    </Card>
  );
}

function Figure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-end tabular-nums">{children}</dd>
    </>
  );
}

function GroupContracts({
  companyId,
  group,
}: {
  companyId: string;
  group: { id: string; name: string };
}) {
  const groupId = group.id;
  const [picking, setPicking] = useState(false);
  const [toAdd, setToAdd] = useState<BatchContract[]>([]);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(DEFAULT_PAGE_LIMIT);
  const { currentData, error, isFetching, isLoading, refetch } =
    useGetContractGroupContractsQuery({ companyId, groupId, page, limit });

  const columns: ReadonlyArray<DataTableColumn<ContractGroupContract>> = [
    {
      id: "contract",
      header: "Contract",
      wrap: true,
      cell: (contract) => <ContractName contract={contract} />,
    },
    {
      id: "side",
      header: "Your side",
      hideBelow: "lg",
      cell: (contract) => SIDE_LABEL[contract.partyType],
    },
    {
      id: "status",
      header: "Status",
      cell: (contract) => <StatusBadge status={contract.status} />,
    },
    {
      id: "value",
      header: "Value",
      numeric: true,
      hideBelow: "md",
      cell: (contract) =>
        formatMoneyMinor(contract.currentValueMinor, contract.currencyCode),
    },
    {
      id: "paid",
      header: "Paid out / received",
      numeric: true,
      cell: (contract) =>
        formatMoneyMinor(contract.paidMinor, contract.currencyCode),
    },
  ];

  return (
    <ListCard
      title="Contracts in this group"
      description="Paid out on contracts you award; received on contracts awarded to you."
      action={
        <Button type="button" onClick={() => setPicking(true)}>
          Add Contracts
        </Button>
      }
    >
      <DataTable
        label="Contracts in this group"
        columns={columns}
        rows={currentData?.data ?? []}
        getRowKey={(contract) => contract.id}
        isLoading={isLoading || (isFetching && !currentData)}
        loadingLabel="Loading the group’s contracts…"
        skeletonRows={3}
        error={
          error
            ? getApiErrorMessage(error, "Unable to load the group’s contracts.")
            : null
        }
        onRetry={() => void refetch()}
        renderCard={(contract) => (
          <>
            <div className="flex items-start justify-between gap-3">
              <ContractName contract={contract} />
              <StatusBadge status={contract.status} />
            </div>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Your side</dt>
              <dd className="text-end">{SIDE_LABEL[contract.partyType]}</dd>
              <dt className="text-muted-foreground">Value</dt>
              <dd className="text-end tabular-nums">
                {formatMoneyMinor(
                  contract.currentValueMinor,
                  contract.currencyCode,
                )}
              </dd>
              <dt className="text-muted-foreground">
                {contract.partyType === EPartyType.AWARDING
                  ? "Paid out"
                  : "Received"}
              </dt>
              <dd className="text-end tabular-nums">
                {formatMoneyMinor(contract.paidMinor, contract.currencyCode)}
              </dd>
            </dl>
          </>
        )}
        empty={
          <DataTableEmpty
            title="No contracts in this group"
            description="Use Add Contracts to choose them, or choose this group on a contract’s overview."
          />
        }
        pagination={
          currentData
            ? {
                meta: currentData.meta,
                itemLabel: "contracts",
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

      <AddContractsDialog
        companyId={companyId}
        group={group}
        open={picking}
        onOpenChange={setPicking}
        onChoose={(contracts) => {
          setPicking(false);
          setToAdd(contracts);
        }}
      />
      <AddToGroupDialog
        companyId={companyId}
        contracts={toAdd}
        group={group}
        open={toAdd.length > 0}
        onOpenChange={(open) => {
          if (!open) setToAdd([]);
        }}
      />
    </ListCard>
  );
}

function ContractName({ contract }: { contract: ContractGroupContract }) {
  return (
    <div className="min-w-0">
      <Link
        href={contractSectionHref(contract.id, "overview")}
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
