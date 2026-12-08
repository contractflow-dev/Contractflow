"use client";

import { useState, type FormEvent } from "react";
import {
  DEFAULT_PAGE_LIMIT,
  MAX_PAGE_LIMIT,
} from "@contractflow/contracts-schema";
import { Button } from "@workspace/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog";
import {
  DataTable,
  DataTableEmpty,
  type DataTableColumn,
} from "@/components/data-table/data-table";
import { DataTableSearch } from "@/components/data-table/data-table-toolbar";
import { StatusBadge } from "@/components/status-badge/status-badge";
import { getApiErrorMessage } from "@/lib/apiError";
import {
  useGetContractsQuery,
  type ContractListItem,
} from "@/services/contractApi";
import { useGetContractGroupContractsQuery } from "@/services/contractGroupsApi";
import type { BatchContract } from "../assign-in-batches";

const COLUMNS: ReadonlyArray<DataTableColumn<ContractListItem>> = [
  {
    id: "contract",
    header: "Contract",
    wrap: true,
    cell: (contract) => (
      <div className="min-w-0">
        <p className="font-medium break-words">{contract.title}</p>
        <p className="text-xs text-muted-foreground">
          {contract.referenceNumber}
        </p>
      </div>
    ),
  },
  {
    id: "status",
    header: "Status",
    cell: (contract) => <StatusBadge status={contract.status} />,
  },
];

/**
 * Chooses company contracts to add to a group: search, tick, then Next
 * hands them on to be added. Contracts already in the group show ticked and
 * locked. Only Company Administrators open it.
 */
export function AddContractsDialog({
  companyId,
  group,
  open,
  onOpenChange,
  onChoose,
}: {
  companyId: string;
  group: { id: string; name: string };
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The chosen contracts, to be added to the group. */
  onChoose: (contracts: BatchContract[]) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-2xl">
        {/* Remounted on every open, so it always starts afresh. */}
        {open ? (
          <ContractPicker
            companyId={companyId}
            group={group}
            onCancel={() => onOpenChange(false)}
            onChoose={onChoose}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function ContractPicker({
  companyId,
  group,
  onCancel,
  onChoose,
}: {
  companyId: string;
  group: { id: string; name: string };
  onCancel: () => void;
  onChoose: (contracts: BatchContract[]) => void;
}) {
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(DEFAULT_PAGE_LIMIT);
  // Kept across pages and searches, so a choice is never lost by looking.
  const [chosen, setChosen] = useState<ReadonlyMap<string, BatchContract>>(
    new Map(),
  );
  const contracts = useGetContractsQuery({
    companyId,
    page,
    limit,
    ...(search ? { search } : {}),
  });
  // Already in the group: shown ticked and locked. A large group's later
  // pages aren't checked here; adding one of those again changes nothing.
  const members = useGetContractGroupContractsQuery({
    companyId,
    groupId: group.id,
    page: 1,
    limit: MAX_PAGE_LIMIT,
  });
  const memberIds = new Set(
    (members.currentData?.data ?? []).map(({ id }) => id),
  );
  const rows = (contracts.currentData?.data ?? []).filter(
    (contract) => !contract.deletedAt,
  );
  const count = chosen.size;

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearch(searchInput.trim());
    setPage(1);
  }

  function select(ids: Set<string>) {
    const next = new Map(chosen);
    for (const row of rows) {
      if (ids.has(row.id)) {
        next.set(row.id, {
          id: row.id,
          referenceNumber: row.referenceNumber,
          title: row.title,
        });
      } else {
        next.delete(row.id);
      }
    }
    setChosen(next);
  }

  return (
    <div className="space-y-5">
      <DialogHeader className="pe-8">
        <DialogTitle>Add contracts to {group.name}</DialogTitle>
        <DialogDescription>
          Tick the contracts to add. Contracts already in this group are ticked
          and can’t be changed here.
        </DialogDescription>
      </DialogHeader>

      <DataTableSearch
        id="add-contracts-search"
        label="Search contracts"
        formLabel="Contracts to add"
        placeholder="Search by title or reference"
        value={searchInput}
        onChange={setSearchInput}
        onSubmit={submitSearch}
        onClear={() => {
          setSearchInput("");
          setSearch("");
          setPage(1);
        }}
      />

      <DataTable
        label="Contracts to add"
        columns={COLUMNS}
        rows={rows}
        getRowKey={(contract) => contract.id}
        selection={{
          selected: new Set(chosen.keys()),
          onChange: select,
          rowLabel: (contract) => `Select ${contract.referenceNumber}`,
          isLocked: (contract) => memberIds.has(contract.id),
        }}
        isLoading={
          contracts.isLoading ||
          (contracts.isFetching && !contracts.currentData)
        }
        loadingLabel="Loading contracts…"
        skeletonRows={4}
        error={
          contracts.error
            ? getApiErrorMessage(contracts.error, "Unable to load contracts.")
            : null
        }
        onRetry={() => void contracts.refetch()}
        empty={
          <DataTableEmpty
            title={
              search ? `No contracts match “${search}”.` : "No contracts yet."
            }
          />
        }
        pagination={
          contracts.currentData
            ? {
                meta: contracts.currentData.meta,
                itemLabel: "contracts",
                isFetching: contracts.isFetching,
                onPageChange: setPage,
                onPageSizeChange: (next) => {
                  setLimit(next);
                  setPage(1);
                },
              }
            : undefined
        }
      />

      <DialogFooter className="items-center sm:justify-between">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {count ? `${count} selected` : "Nothing selected yet"}
        </p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={count === 0}
            onClick={() => onChoose([...chosen.values()])}
          >
            Next
          </Button>
        </div>
      </DialogFooter>
    </div>
  );
}
