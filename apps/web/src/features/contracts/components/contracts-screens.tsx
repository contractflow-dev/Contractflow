"use client";

import Link from "next/link";
import { useCallback, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { ContractLifecycleManagement } from "./contract-lifecycle-management";
import {
  EPartyType,
  EContractSortField,
  EContractStatus,
  EContractType,
  ESortOrder,
  type ContractActivityTarget,
} from "@contractflow/contracts-schema";
import {
  RiAddLine,
  RiAwardLine,
  RiBuilding2Line,
  RiCalendarCheckLine,
  RiCalendarScheduleLine,
  RiFundsLine,
  RiFileList3Line,
  RiFlagLine,
  RiRefreshLine,
  type RemixiconComponentType,
} from "@remixicon/react";
import { Alert, AlertDescription } from "@workspace/ui/components/alert";
import {
  NativeSelect,
  NativeSelectOption,
} from "@workspace/ui/components/native-select";
import { cn } from "@/lib/utils";
import { Button, buttonVariants } from "@workspace/ui/components/button";
import { Card, CardContent } from "@workspace/ui/components/card";
import { DataTableFilters } from "@/components/data-table/data-table-filters";
import { ListCard } from "@/components/data-table/list-card";
import {
  DataTable,
  DataTableEmpty,
  DataTableRowActions,
  type DataTableColumn,
} from "@/components/data-table/data-table";
import {
  DataTableSearch,
  DataTableToolbar,
} from "@/components/data-table/data-table-toolbar";
import { DropdownMenuLinkItem } from "@workspace/ui/components/dropdown-menu";
import {
  ARCHIVED_STATUS,
  StatusBadge,
} from "@/components/status-badge/status-badge";
import {
  StatusLegendDisclosure,
  type StatusLegendItem,
} from "@/components/status-badge/status-legend";
import { PageHeader } from "@/components/page-header/page-header";
import { useUserTimeZone } from "@/hooks/use-user-time-zone";
import { getApiErrorMessage, getApiErrorStatus } from "@/lib/apiError";
import {
  EMPTY_VALUE,
  formatCalendarDate,
  formatDateTime,
  formatMoneyMinor,
  humanizeEnumValue,
  todayAsCalendarDate,
} from "@/lib/format";
import type {
  Contract,
  ContractListItem,
  ContractPartySummary,
  ContractStatusHistory,
} from "@/services/contractApi";
import { ContractRoleAssignmentManagement } from "./contract-role-assignment-management";
import { parseContractWorkspace } from "../contract-workspaces";
import { ContractSignatoryManagement } from "./contract-signatory-management";
import { ContractDocuments } from "./contract-documents";
import { ContractSiteManagement } from "./contract-site-management";
import { useContractDetails } from "../_hooks/use-contract-details";
import { useContractSectionAccess } from "../_hooks/use-contract-section-access";
import {
  CONTRACT_UNAVAILABLE_TEXT,
  NEW_CONTRACT_PATH,
  contractSectionHref,
  isRestrictedContractSection,
  type ContractSection,
} from "../contract-sections";
import { ContractActivity } from "./contract-activity";
import { ContractGroupField } from "@/features/contract-groups/components/contract-group-field";
import { AddToGroupDialog } from "@/features/contract-groups/components/add-to-group-dialog";
import { useRemoveFromGroups } from "@/features/contract-groups/group-changes";
import { SelectionBar } from "@/components/data-table/selection-bar";
import { useCarriedSelection } from "@/components/data-table/use-carried-selection";
import { notifyInfo } from "@/lib/notify";
import { VariationApprovalsCard } from "./variation-approvals";
import { ContractWorkspaceCards } from "./contract-workspace-cards";
import {
  ArchivedContractNotice,
  RestoreContractButton,
} from "./contract-archive";
import {
  contractSortOptions,
  useContractsList,
} from "../_hooks/use-contracts-list";
import {
  CONTRACT_STATUS_FILTERS,
  useContractStatusCounts,
} from "../_hooks/use-contract-status-counts";

/** What each contract status means, in the terms the lifecycle actions use. */
const contractStatusLegend: StatusLegendItem[] = [
  {
    status: EContractStatus.DRAFT,
    description: "Created and being set up. It can be activated.",
  },
  {
    status: EContractStatus.ACTIVE,
    description: "In progress. It can be suspended or completed.",
  },
  {
    status: EContractStatus.SUSPENDED,
    description: "On hold until someone resumes it.",
  },
  {
    status: EContractStatus.COMPLETED,
    description: "Finished. A completed contract can't change status again.",
  },
];

const archivedStatusLegend: StatusLegendItem = {
  status: ARCHIVED_STATUS,
  description:
    "Removed from the register. A Company Administrator can restore it.",
};

function parseActivityTarget(
  params: ReturnType<typeof useSearchParams>,
): ContractActivityTarget | null {
  const type = params.get("targetType");
  const id = params.get("targetId");
  const section = params.get("targetSection");
  const validTypes = [
    "contract_site",
    "contract_party",
    "contract_party_invitation",
    "contract_role_assignment",
    "contract_role_invitation",
    "document",
  ] as const;
  const validSections = [
    "parties",
    "roles",
    "sites",
    "signatories",
    "documents",
  ] as const;
  if (
    !id ||
    !validTypes.includes(type as (typeof validTypes)[number]) ||
    !validSections.includes(section as (typeof validSections)[number])
  ) {
    return null;
  }
  const target: ContractActivityTarget = {
    type: type as ContractActivityTarget["type"],
    id,
    section: section as ContractActivityTarget["section"],
  };
  const versionId = params.get("targetVersionId");
  const workspace = params.get("targetWorkspace");
  if (versionId) target.versionId = versionId;
  if (
    workspace === "project" ||
    workspace === "hse" ||
    workspace === "finance"
  ) {
    target.workspace = workspace;
  }
  return target;
}

/**
 * Takes the ticked contracts out of their groups, with Undo. Rendered only
 * while contracts are ticked, so the register reads the group API only then.
 */
function RemoveFromGroupButton({
  companyId,
  contracts,
  onStatus,
  onRemoved,
}: {
  companyId: string;
  contracts: readonly ContractListItem[];
  /** Progress for the selection bar, or null when done. */
  onStatus: (status: string | null) => void;
  onRemoved: (removed: readonly { id: string }[]) => void;
}) {
  const removeFromGroups = useRemoveFromGroups(companyId);
  const [running, setRunning] = useState(false);
  const remove = async () => {
    setRunning(true);
    onStatus("Checking groups…");
    try {
      onRemoved(
        await removeFromGroups(contracts, (done, total) =>
          onStatus(`Removing… ${done} of ${total}`),
        ),
      );
    } finally {
      setRunning(false);
      onStatus(null);
    }
  };
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={running}
      aria-busy={running || undefined}
      onClick={() => void remove()}
    >
      Remove from group
    </Button>
  );
}

/**
 * One filter of the register, as its own dropdown that applies at once. The
 * label is for assistive technology; the first option says what it shows.
 */
function FilterSelect({
  id,
  label,
  value,
  options,
  onChange,
  className,
}: {
  id: string;
  label: string;
  value: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0 sm:w-44 xl:w-40", className)}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <NativeSelect
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="w-full"
      >
        {options.map((option) => (
          <NativeSelectOption key={option.value} value={option.value}>
            {option.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </div>
  );
}

/** A contract row's key, for the selection. */
const contractKey = (contract: ContractListItem) => contract.id;

export function ContractsList({
  companyId,
  canViewArchived,
  canCreateContracts,
}: {
  companyId: string;
  /** The server's membership.canManageCompany for this company. */
  canViewArchived: boolean;
  /** The server's membership.canManageCompany for this company. */
  canCreateContracts: boolean;
}) {
  const {
    searchInput,
    setSearchInput,
    search,
    status,
    setStatus,
    contractType,
    setContractType,
    includeDeleted,
    setIncludeDeleted,
    sort,
    setSort,
    sortBy,
    sortOrder,
    toggleSort,
    setPage,
    setLimit,
    currentData,
    error,
    isFetching,
    isLoading,
    refetch,
    submitSearch,
    clearSearch,
    hasFilters,
    clearFilters,
    hasDropdownFilters,
    resetFilters,
  } = useContractsList(companyId, { canViewArchived });
  const counts = useContractStatusCounts(companyId, {
    search,
    contractType,
    includeDeleted,
  });
  const initialLoading = isLoading || (isFetching && !currentData);
  const contracts = currentData?.data ?? [];
  // Company Administrators tick contracts to add them to a group or take
  // them out. Archived contracts can't be grouped. Ticks outlast another
  // page or sort; a new search or filter changes what can be picked from,
  // so it starts afresh and says so.
  const canSelect = canCreateContracts && !includeDeleted;
  const announceDropped = useCallback(
    (count: number) =>
      notifyInfo(
        "Selection cleared",
        `The search or filters changed, so ${count} ticked contract${
          count === 1 ? " was" : "s were"
        } let go.`,
      ),
    [],
  );
  const selection = useCarriedSelection({
    scope: [companyId, search, status, includeDeleted].join("|"),
    rows: contracts,
    getKey: contractKey,
    onDropped: announceDropped,
  });
  const [addingToGroup, setAddingToGroup] = useState(false);
  // "Removing… 3 of 12" while contracts come out of their groups.
  const [removing, setRemoving] = useState<string | null>(null);
  const newContractLink = (
    // For company administrators; the API makes the same check when the
    // contract is created.
    <Link href={NEW_CONTRACT_PATH} className={buttonVariants()}>
      <RiAddLine aria-hidden="true" data-icon="inline-start" />
      New contract
    </Link>
  );

  return (
    <div className="space-y-4">
      {/* Company Administrators oversee every contract the company is a
          party to; other members see only those they hold a role on. */}
      {/* Only the page title sits above the register; everything about the
          register, its description and action included, is in its card. */}
      <PageHeader title="Contract Register" />

      <ListCard
        title="Contracts"
        description={
          canCreateContracts
            ? "Manage and monitor the contracts your company is a party to. Open one to see its parties, roles, sites and history."
            : "Contracts you hold a role on. Open one to see its parties and history, and your workspaces."
        }
        action={canCreateContracts ? newContractLink : null}
      >
        <div className="space-y-3">
          {/* One line from xl, where the content beside the sidebar fits it:
              the search fills what the filters leave. Narrower, the search
              sits above the filters. */}
          <div className="flex flex-col gap-2 xl:flex-row xl:items-center">
            <DataTableSearch
              id="contract-search"
              label="Search contracts"
              formLabel="Contracts"
              placeholder="Search by title or reference"
              value={searchInput}
              onChange={setSearchInput}
              onSubmit={submitSearch}
              onClear={clearSearch}
              className="xl:max-w-none xl:min-w-56 xl:flex-1"
            />
            {/* Each filter applies as soon as it is picked. */}
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center xl:shrink-0 xl:flex-nowrap">
              <FilterSelect
                id="contract-status-filter"
                label="Status"
                value={status}
                onChange={(value) => setStatus(value as typeof status)}
                options={CONTRACT_STATUS_FILTERS.map((value) => ({
                  value,
                  label: `${value ? humanizeEnumValue(value) : "All statuses"}${
                    counts[value] === undefined ? "" : ` (${counts[value]})`
                  }`,
                }))}
              />
              <FilterSelect
                id="contract-type-filter"
                label="Type"
                value={contractType}
                onChange={(value) =>
                  setContractType(value as typeof contractType)
                }
                options={[
                  { value: "", label: "All types" },
                  ...Object.values(EContractType).map((value) => ({
                    value,
                    label: humanizeEnumValue(value),
                  })),
                ]}
              />
              {/* The API lists archived contracts only to company
                  administrators, and only those this company created. */}
              {canViewArchived ? (
                <FilterSelect
                  id="contract-archived-filter"
                  label="Archived"
                  value={includeDeleted ? "archived" : ""}
                  onChange={(value) => setIncludeDeleted(value === "archived")}
                  options={[
                    { value: "", label: "Current contracts" },
                    { value: "archived", label: "Archived only" },
                  ]}
                />
              ) : null}
              {/* Phones show cards, without the column headers that sort. */}
              <FilterSelect
                id="contract-sort"
                label="Sort"
                className="md:hidden"
                value={sort}
                onChange={setSort}
                options={contractSortOptions}
              />
              {/* Only for the dropdowns: the search has its own ✕. */}
              {hasDropdownFilters ? (
                <Button type="button" variant="ghost" onClick={resetFilters}>
                  <RiRefreshLine aria-hidden="true" data-icon="inline-start" />
                  Reset filters
                </Button>
              ) : null}
            </div>
          </div>
        </div>

        <DataTable
          label="Contracts"
          columns={REGISTER_COLUMNS}
          selection={
            canSelect
              ? {
                  selected: selection.selected,
                  onChange: selection.setSelected,
                  rowLabel: (contract) => `Select ${contract.referenceNumber}`,
                }
              : undefined
          }
          rows={contracts}
          getRowKey={(contract) => contract.id}
          sort={{
            columnId: registerSortColumn(sortBy),
            direction: sortOrder === ESortOrder.ASC ? "asc" : "desc",
            onSort: (columnId) => {
              const field = REGISTER_SORT_FIELDS[columnId];
              if (field) toggleSort(field);
            },
          }}
          rowActions={(contract) => (
            <>
              {/* Restoring is the archived contract's main action, so it stays
                in the row rather than in the menu. */}
              {contract.deletedAt ? (
                <RestoreContractButton
                  companyId={companyId}
                  contract={contract}
                />
              ) : null}
              <ContractRowActions contract={contract} />
            </>
          )}
          renderCard={(contract) => (
            <>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <ContractTitle contract={contract} />
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {contract.referenceNumber} ·{" "}
                    {humanizeEnumValue(contract.contractType)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <StatusBadge
                    status={
                      contract.deletedAt ? ARCHIVED_STATUS : contract.status
                    }
                  />
                  <ContractRowActions contract={contract} />
                </div>
              </div>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
                <dt className="text-muted-foreground">Counterparty</dt>
                <dd className="min-w-0 text-end">
                  <Counterparties contract={contract} />
                </dd>
                <dt className="text-muted-foreground">Value</dt>
                <dd className="text-end tabular-nums">
                  {formatMoneyMinor(
                    contract.currentValueMinor,
                    contract.currencyCode,
                  )}
                </dd>
                <dt className="text-muted-foreground">Dates</dt>
                <dd className="text-end">
                  {formatCalendarDate(contract.startDate)} –{" "}
                  {formatCalendarDate(
                    contract.revisedEndDate || contract.endDate,
                  )}
                </dd>
              </dl>
              {contract.deletedAt ? (
                <RestoreContractButton
                  companyId={companyId}
                  contract={contract}
                />
              ) : null}
            </>
          )}
          isLoading={initialLoading}
          loadingLabel="Loading contracts…"
          error={
            error
              ? getApiErrorMessage(error, "Unable to load contracts.")
              : null
          }
          onRetry={() => void refetch()}
          empty={registerEmptyState()}
          pagination={
            currentData
              ? {
                  meta: currentData.meta,
                  itemLabel: "contracts",
                  isFetching,
                  onPageChange: setPage,
                  onPageSizeChange: setLimit,
                }
              : undefined
          }
        />
      </ListCard>

      {canSelect ? (
        <>
          <SelectionBar
            count={selection.items.length}
            label="Selected contracts"
            noun={["contract", "contracts"]}
            status={removing ?? undefined}
            onClear={selection.clear}
          >
            <Button
              type="button"
              size="sm"
              disabled={Boolean(removing)}
              onClick={() => setAddingToGroup(true)}
            >
              Add to group
            </Button>
            <RemoveFromGroupButton
              companyId={companyId}
              contracts={selection.items}
              onStatus={setRemoving}
              onRemoved={(removed) =>
                selection.release(removed.map(({ id }) => id))
              }
            />
          </SelectionBar>
          <AddToGroupDialog
            companyId={companyId}
            contracts={selection.items}
            open={addingToGroup}
            onOpenChange={setAddingToGroup}
            // Keep ticked only what still needs attention.
            onAdded={(added) => selection.release(added.map(({ id }) => id))}
          />
        </>
      ) : null}
    </div>
  );

  /**
   * Says why the register is empty: nothing exists yet, or nothing matches
   * the search, the status filter or the archived filter, each with the
   * action that undoes it.
   */
  function registerEmptyState() {
    if (!hasFilters) {
      return (
        <DataTableEmpty
          title="No contracts yet."
          description={
            canCreateContracts
              ? "Contracts your company creates, or joins when invited, will appear here."
              : "Contracts appear here once a Company Administrator or workspace administrator gives you a role on them."
          }
          action={canCreateContracts ? newContractLink : undefined}
        />
      );
    }
    if (search) {
      const otherFilters = Boolean(status || includeDeleted);
      return (
        <DataTableEmpty
          title={`No contracts match “${search}”.`}
          description={
            otherFilters
              ? "Nothing matches this search with the filters you've chosen. Try another search, or clear the filters."
              : "Try searching for another title or reference."
          }
          action={
            <Button
              type="button"
              variant="outline"
              onClick={otherFilters ? clearFilters : clearSearch}
            >
              {otherFilters ? "Clear filters" : "Clear search"}
            </Button>
          }
        />
      );
    }
    if (status) {
      return (
        <DataTableEmpty
          title={`No ${humanizeEnumValue(status).toLowerCase()} contracts.`}
          description={
            includeDeleted
              ? "None of the archived contracts has this status."
              : "No contracts you can see have this status."
          }
          action={
            <Button
              type="button"
              variant="outline"
              onClick={() => setStatus("")}
            >
              Show all contracts
            </Button>
          }
        />
      );
    }
    return (
      <DataTableEmpty
        title="No archived contracts."
        description="Contracts your company created and then archived appear here."
        action={
          <Button
            type="button"
            variant="outline"
            onClick={() => setIncludeDeleted(false)}
          >
            Show contracts in use
          </Button>
        }
      />
    );
  }
}

/** The register's sortable columns and the API field each sorts by. */
const REGISTER_SORT_FIELDS: Record<string, EContractSortField> = {
  contract: EContractSortField.TITLE,
  status: EContractSortField.STATUS,
  startDate: EContractSortField.START_DATE,
  endDate: EContractSortField.END_DATE,
};

/** The column the register is sorted by, if it is one of its columns. */
function registerSortColumn(sortBy: EContractSortField): string | null {
  return (
    Object.keys(REGISTER_SORT_FIELDS).find(
      (columnId) => REGISTER_SORT_FIELDS[columnId] === sortBy,
    ) ?? null
  );
}

/** A contract's parties: the companies recorded on it, and when they signed. */
const PARTY_COLUMNS: ReadonlyArray<DataTableColumn<ContractPartySummary>> = [
  {
    id: "company",
    header: "Company",
    wrap: true,
    className: "min-w-40",
    cell: (party) => party.companyName,
  },
  {
    id: "partyType",
    header: "Party type",
    cell: (party) => humanizeEnumValue(party.partyType),
  },
  {
    id: "signed",
    header: "Signed",
    className: "tabular-nums",
    // Recorded as a signing date, so shown as one.
    cell: (party) =>
      formatCalendarDate(party.signedAt, { fallback: "Not signed" }),
  },
];

/**
 * The status history's predefined filters: every contract status, matching
 * changes to or from it (the API's rule). "" is all changes.
 */
const STATUS_HISTORY_FILTERS = [
  "",
  EContractStatus.DRAFT,
  EContractStatus.ACTIVE,
  EContractStatus.SUSPENDED,
  EContractStatus.COMPLETED,
] as const;

/** A contract's status changes, with times in the viewer's time zone. */
function historyColumns(
  timeZone: string | undefined,
): ReadonlyArray<DataTableColumn<ContractStatusHistory>> {
  return [
    {
      id: "changed",
      header: "Changed",
      className: "tabular-nums",
      cell: (entry) => (
        <time dateTime={entry.changedAt}>
          {formatDateTime(entry.changedAt, { timeZone })}
        </time>
      ),
    },
    {
      id: "from",
      header: "From",
      cell: (entry) =>
        entry.fromStatus ? (
          <StatusBadge status={entry.fromStatus} />
        ) : (
          EMPTY_VALUE
        ),
    },
    {
      id: "to",
      header: "To",
      cell: (entry) => <StatusBadge status={entry.toStatus} />,
    },
    {
      id: "reason",
      header: "Reason",
      wrap: true,
      className: "min-w-48",
      cell: (entry) => entry.reason || EMPTY_VALUE,
    },
  ];
}

/** The register's columns, from the contract list API's fields. */
const REGISTER_COLUMNS: ReadonlyArray<DataTableColumn<ContractListItem>> = [
  {
    id: "contract",
    header: "Contract",
    sortable: true,
    wrap: true,
    className: "min-w-56",
    cell: (contract) => (
      <>
        <ContractTitle contract={contract} />
        <p className="mt-0.5 text-xs text-muted-foreground">
          {contract.referenceNumber} ·{" "}
          {humanizeEnumValue(contract.contractType)}
        </p>
      </>
    ),
  },
  {
    id: "counterparty",
    header: "Counterparty",
    wrap: true,
    className: "min-w-44",
    cell: (contract) => <Counterparties contract={contract} />,
  },
  {
    id: "value",
    header: "Value",
    numeric: true,
    cell: (contract) =>
      formatMoneyMinor(contract.currentValueMinor, contract.currencyCode),
  },
  {
    id: "status",
    header: "Status",
    sortable: true,
    cell: (contract) => (
      <StatusBadge
        status={contract.deletedAt ? ARCHIVED_STATUS : contract.status}
      />
    ),
  },
  {
    id: "startDate",
    header: "Start date",
    sortable: true,
    className: "tabular-nums",
    cell: (contract) => formatCalendarDate(contract.startDate),
  },
  {
    id: "endDate",
    header: "End date",
    sortable: true,
    className: "tabular-nums",
    cell: (contract) =>
      formatCalendarDate(contract.revisedEndDate || contract.endDate),
  },
];

/**
 * A contract's secondary actions: the sections every reader of a listed
 * contract may open. Restricted sections and lifecycle actions stay on the
 * contract, where the API's permissions decide what is offered.
 */
function ContractRowActions({ contract }: { contract: ContractListItem }) {
  return (
    <DataTableRowActions
      label={`Actions for ${contract.referenceNumber} · ${contract.title}`}
    >
      <DropdownMenuLinkItem
        render={<Link href={contractSectionHref(contract.id, "overview")} />}
      >
        View contract
      </DropdownMenuLinkItem>
      <DropdownMenuLinkItem
        render={<Link href={contractSectionHref(contract.id, "parties")} />}
      >
        View parties
      </DropdownMenuLinkItem>
      <DropdownMenuLinkItem
        render={<Link href={contractSectionHref(contract.id, "history")} />}
      >
        View status history
      </DropdownMenuLinkItem>
    </DataTableRowActions>
  );
}

/**
 * The other companies party to the contract, with their role. The API lists
 * them under the same rule as the contract's Parties section, and not for
 * archived contracts.
 */
export function Counterparties({ contract }: { contract: ContractListItem }) {
  const counterparties = contract.counterparties ?? [];
  if (contract.deletedAt) {
    return <span className="text-muted-foreground">Not shown</span>;
  }
  if (!counterparties.length) {
    return <span className="text-muted-foreground">None yet</span>;
  }
  return (
    <ul className="space-y-0.5">
      {counterparties.map((party, index) => (
        <li
          key={`${party.companyName}-${party.partyType}-${index}`}
          className="break-words"
        >
          {party.companyName}{" "}
          <span className="text-xs text-muted-foreground">
            ({humanizeEnumValue(party.partyType)})
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The contract's title, linking to its detail page. An archived contract
 * opens read-only; only its creating company's administrators list it.
 */
function ContractTitle({ contract }: { contract: Contract }) {
  return (
    <Link
      className="font-medium break-words text-primary underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:ring-3 focus-visible:ring-ring/30 focus-visible:outline-none"
      href={contractSectionHref(contract.id, "overview")}
    >
      {contract.title}
    </Link>
  );
}

export function ContractDetail({
  companyId,
  contractId,
  section,
  viewer,
}: {
  companyId: string;
  contractId: string;
  section: ContractSection;
  /** The signed-in member, so the activity timeline can say "You". */
  viewer?: {
    membershipId: string;
    companyName: string;
    /** A Company Administrator, who may give variations' second approval. */
    canManageCompany?: boolean;
  };
}) {
  const searchParams = useSearchParams();
  const target = parseActivityTarget(searchParams);
  // "Assign member" links open the Roles section on one workspace.
  const rolesWorkspace = parseContractWorkspace(
    searchParams?.get("workspace") ?? "",
  );
  const query = { companyId, contractId };
  const timeZone = useUserTimeZone();
  const {
    detail,
    error: contractError,
    isLoading: contractLoading,
    refetch: refetchContract,
    parties,
    partiesError,
    partiesLoading,
    refetchParties,
    history,
    historyError,
    historyLoading,
    historyFetching,
    refetchHistory,
    setHistoryPage,
    setHistoryPageSize,
    historyFilters,
    setHistoryFilters,
    clearHistoryFilters,
  } = useContractDetails(query, { timeZone });
  const historyFiltered = Boolean(
    historyFilters.status || historyFilters.fromDay || historyFilters.toDay,
  );
  const access = useContractSectionAccess({
    companyId,
    contractId,
    contract: detail?.contract,
  });

  if (contractLoading) {
    return (
      <p
        role="status"
        className="py-12 text-center text-sm text-muted-foreground"
      >
        Loading contract…
      </p>
    );
  }

  if (contractError || !detail) {
    // Not found also covers "not visible to you"; retrying can't change that.
    const notFound = getApiErrorStatus(contractError) === 404;
    return (
      <div className="space-y-4">
        <Link
          className="text-sm text-primary underline-offset-4 hover:underline"
          href="/dashboards/contracts"
        >
          Back to contracts
        </Link>
        <Alert variant="destructive">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span>
              {notFound
                ? `Contract was not found. ${CONTRACT_UNAVAILABLE_TEXT}`
                : getApiErrorMessage(
                    contractError,
                    "Unable to load this contract.",
                  )}
            </span>
            {contractError && !notFound ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => void refetchContract()}
              >
                Retry
              </Button>
            ) : null}
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const contract = detail.contract;
  // A contract has two sides, so at most one other company.
  const counterparty = parties?.find(
    (party) => party.companyId !== detail.membership.companyId,
  );
  return (
    // The header sits 24px above the content; the cards are 16px apart, so
    // the header reads as the page's, not as one more card.
    <div className="space-y-6">
      {/* One 8px gap between the header's lines, none set by the lines. */}
      <div className="flex flex-col items-start gap-2">
        {/* From md up the breadcrumb and the contract menu lead back. */}
        <Link
          className="text-sm text-primary underline-offset-4 hover:underline md:hidden"
          href="/dashboards/contracts"
        >
          Back to contracts
        </Link>
        <div className="flex w-full flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-sm text-muted-foreground">
              {contract.referenceNumber} ·{" "}
              {humanizeEnumValue(contract.contractType)}
            </p>
            <h1 className="type-page-title break-words">{contract.title}</h1>
          </div>
          <div className="flex flex-wrap gap-2">
            {contract.deletedAt ? (
              <StatusBadge status={ARCHIVED_STATUS} />
            ) : null}
            <StatusBadge status={contract.status} />
          </div>
        </div>
        {contract.description ? (
          <p className="max-w-[65ch] text-sm leading-6 text-muted-foreground">
            {contract.description}
          </p>
        ) : null}
        {contract.deletedAt ? null : (
          <ContractGroupField
            companyId={companyId}
            contractId={contractId}
            canManage={viewer?.canManageCompany === true}
          />
        )}
      </div>

      <div className="space-y-4">
        <ArchivedContractNotice companyId={companyId} contract={contract} />

        {section === "overview" ? (
          <>
            {/* Each detail is a card of its own, straight on the page. */}
            <section aria-labelledby="contract-details-heading">
              <h2
                id="contract-details-heading"
                className="mb-2 type-section-title"
              >
                Contract details
              </h2>
              {/* The counterparty and the values in a row of three, the dates
                    in a row of four, so no row has a gap. */}
              <ul className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-12">
                <DetailValue
                  label="Counterparty"
                  icon={RiBuilding2Line}
                  className="col-span-2 xl:col-span-4"
                  value={
                    counterparty ? (
                      <>
                        {counterparty.companyName}{" "}
                        <span className="text-xs font-normal text-muted-foreground">
                          ({humanizeEnumValue(counterparty.partyType)})
                        </span>
                      </>
                    ) : partiesLoading ? (
                      "Loading…"
                    ) : partiesError ? (
                      "Couldn’t be loaded"
                    ) : (
                      "None yet"
                    )
                  }
                />
                <DetailValue
                  label="Original value"
                  icon={RiFileList3Line}
                  tone="original"
                  className="col-span-2 lg:col-span-1 xl:col-span-4"
                  value={formatMoneyMinor(
                    contract.originalValueMinor,
                    contract.currencyCode,
                  )}
                />
                <DetailValue
                  label="Current value"
                  icon={RiFundsLine}
                  tone="current"
                  className="col-span-2 lg:col-span-1 xl:col-span-4"
                  value={formatMoneyMinor(
                    contract.currentValueMinor,
                    contract.currencyCode,
                  )}
                />
                <DetailValue
                  label="Award date"
                  icon={RiAwardLine}
                  className="xl:col-span-3"
                  value={formatCalendarDate(contract.awardDate)}
                />
                <DetailValue
                  label="Start date"
                  icon={RiFlagLine}
                  className="xl:col-span-3"
                  value={formatCalendarDate(contract.startDate)}
                />
                <DetailValue
                  label="Original end date"
                  icon={RiCalendarCheckLine}
                  className="xl:col-span-3"
                  value={formatCalendarDate(contract.endDate)}
                />
                {/* Set by approved variations only (decision D-05). */}
                <DetailValue
                  label="Revised end date"
                  icon={RiCalendarScheduleLine}
                  className="xl:col-span-3"
                  tone={contract.revisedEndDate ? "changed" : "empty"}
                  value={
                    contract.revisedEndDate
                      ? formatCalendarDate(contract.revisedEndDate)
                      : "No approved time change"
                  }
                />
              </ul>
            </section>
            {viewer?.canManageCompany &&
            detail.membership.partyType === EPartyType.AWARDING &&
            !contract.deletedAt ? (
              <VariationApprovalsCard
                companyId={companyId}
                contractId={contractId}
              />
            ) : null}
            <ContractWorkspaceCards
              companyId={companyId}
              contractId={contractId}
              contractReference={contract.referenceNumber}
              archived={Boolean(contract.deletedAt)}
              canAssignRoles={access.roles === true}
            />
            <ContractLifecycleManagement
              companyId={companyId}
              contract={contract}
              part="manage"
            />
          </>
        ) : null}

        {section === "parties" ? (
          <>
            <ListCard
              title="Contract parties"
              description="Companies recorded as parties to this contract."
            >
              <DataTable
                label="Contract parties"
                columns={PARTY_COLUMNS}
                rows={parties ?? []}
                getRowKey={(party) => party.id}
                isLoading={partiesLoading}
                loadingLabel="Loading parties…"
                skeletonRows={3}
                error={
                  partiesError
                    ? getApiErrorMessage(
                        partiesError,
                        "Unable to load contract parties.",
                      )
                    : null
                }
                onRetry={() => void refetchParties()}
                empty={
                  <DataTableEmpty title="No party details are available." />
                }
              />
            </ListCard>
            <ContractLifecycleManagement
              companyId={companyId}
              contract={contract}
              part="invitations"
              target={target}
            />
          </>
        ) : null}

        {isRestrictedContractSection(section) ? (
          <RestrictedSection
            allowed={access[section]}
            overviewHref={contractSectionHref(contractId, "overview")}
          >
            {section === "roles" ? (
              <ContractRoleAssignmentManagement
                companyId={companyId}
                contractId={contractId}
                contractLabel={`${contract.referenceNumber} · ${contract.title}`}
                initialWorkspace={rolesWorkspace ?? undefined}
                target={target}
              />
            ) : section === "sites" ? (
              <ContractSiteManagement
                companyId={companyId}
                contract={contract}
                target={target}
              />
            ) : (
              <ContractSignatoryManagement
                companyId={companyId}
                contract={contract}
                target={target}
              />
            )}
          </RestrictedSection>
        ) : null}

        {section === "documents" ? (
          <ContractDocuments
            companyId={companyId}
            contract={contract}
            target={target}
          />
        ) : null}

        {section === "history" ? (
          <ListCard
            title="Status history"
            description="Recorded status changes, newest first. Filter by a status the contract moved to or from, or by when it changed."
          >
            <DataTableToolbar>
              <DataTableFilters
                label="status history"
                fields={[
                  {
                    kind: "select",
                    id: "status",
                    label: "Status",
                    value: historyFilters.status,
                    options: STATUS_HISTORY_FILTERS.map((value) => ({
                      value,
                      label: value ? humanizeEnumValue(value) : "All changes",
                    })),
                  },
                  {
                    kind: "dateRange",
                    id: "changed",
                    label: "Changed between",
                    from: historyFilters.fromDay,
                    to: historyFilters.toDay,
                    max: todayAsCalendarDate(),
                  },
                ]}
                onApply={(next) =>
                  setHistoryFilters({
                    status: next.status as typeof historyFilters.status,
                    fromDay: next["changed.from"],
                    toDay: next["changed.to"],
                  })
                }
              />
            </DataTableToolbar>
            <DataTable
              label="Status history"
              columns={historyColumns(timeZone)}
              rows={history?.data ?? []}
              getRowKey={(entry) => entry.id}
              isLoading={historyLoading}
              loadingLabel="Loading status history…"
              skeletonRows={3}
              error={
                historyError
                  ? getApiErrorMessage(
                      historyError,
                      "Unable to load status history.",
                    )
                  : null
              }
              onRetry={() => void refetchHistory()}
              empty={
                historyFiltered ? (
                  <DataTableEmpty
                    title="No status changes match these filters."
                    description="Try another status or dates, or clear the filters to see every change."
                    action={
                      <Button
                        type="button"
                        variant="outline"
                        onClick={clearHistoryFilters}
                      >
                        Clear filters
                      </Button>
                    }
                  />
                ) : (
                  <DataTableEmpty title="No status changes have been recorded." />
                )
              }
              pagination={
                history
                  ? {
                      meta: history.meta,
                      itemLabel: "status changes",
                      isFetching: historyFetching,
                      onPageChange: setHistoryPage,
                      onPageSizeChange: setHistoryPageSize,
                    }
                  : undefined
              }
            />
          </ListCard>
        ) : null}

        {/* A separate request: each section still works if the other fails. */}
        {section === "history" ? (
          <ContractActivity
            companyId={companyId}
            contractId={contractId}
            viewer={viewer}
            sectionAccess={access}
          />
        ) : null}
      </div>
    </div>
  );
}

/**
 * A section only some users can use. While the server permissions load it
 * says so; without permission it explains instead of showing an empty page.
 * The API enforces access either way.
 */
function RestrictedSection({
  allowed,
  overviewHref,
  children,
}: {
  allowed: boolean | undefined;
  overviewHref: string;
  children: ReactNode;
}) {
  if (allowed === undefined) {
    return (
      <p role="status" className="py-6 text-sm text-muted-foreground">
        Checking your access…
      </p>
    );
  }
  if (!allowed) {
    return (
      <Alert>
        <AlertDescription className="space-y-2">
          <p>
            This section isn&apos;t available to you on this contract. It is
            shown to people who can manage it for their company.
          </p>
          <Link
            className="text-sm text-primary underline-offset-4 hover:underline"
            href={overviewHref}
          >
            Back to the contract overview
          </Link>
        </AlertDescription>
      </Alert>
    );
  }
  return children;
}

/**
 * How a contract detail looks. Colour is spent on the current value alone, the
 * figure people open the page for; the rest are plain cards with an icon.
 */
const DETAIL_TONES = {
  plain: {
    card: undefined,
    icon: "bg-accent text-accent-foreground",
    value: "text-sm font-medium",
  },
  original: {
    card: undefined,
    icon: "bg-accent text-accent-foreground",
    value: "text-lg leading-tight font-normal",
  },
  /** Navy; on dark pages, where navy wouldn't show, the brand colour deepened. */
  current: {
    card: "[--card:var(--navy)] [--card-foreground:var(--navy-foreground)] [--muted-foreground:color-mix(in_oklch,var(--navy-foreground)_75%,transparent)] dark:[--card:color-mix(in_srgb,var(--primary)_20%,var(--background))] dark:[--card-foreground:var(--foreground)] dark:[--muted-foreground:color-mix(in_oklch,var(--foreground)_75%,transparent)] dark:ring-primary/35",
    icon: "bg-primary text-primary-foreground",
    value: "text-lg leading-tight font-semibold",
  },
  /** A date that replaced the original; its label says so too. */
  changed: {
    card: undefined,
    icon: "bg-warning-soft text-warning-soft-foreground",
    value: "text-sm font-medium",
  },
  /** Nothing recorded yet. */
  empty: {
    card: undefined,
    icon: "bg-muted text-muted-foreground",
    value: "text-sm text-muted-foreground",
  },
} as const;

/** One contract detail in its own card. */
function DetailValue({
  label,
  value,
  icon: Icon,
  tone = "plain",
  className,
}: {
  label: string;
  value: ReactNode;
  icon: RemixiconComponentType;
  tone?: keyof typeof DETAIL_TONES;
  /** The columns it takes in the grid. */
  className?: string;
}) {
  const look = DETAIL_TONES[tone];
  return (
    <li className={className}>
      <Card
        size="sm"
        className={cn(
          "@container h-full max-sm:data-[size=sm]:[--card-spacing:--spacing(3)]",
          look.card,
        )}
      >
        <CardContent className="flex items-center gap-3">
          {/* Left out of the narrowest cards, where the value needs the room. */}
          <span
            aria-hidden="true"
            className={cn(
              "hidden size-9 shrink-0 place-items-center rounded-xl @min-[11rem]:grid",
              look.icon,
            )}
          >
            <Icon className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className={cn("mt-0.5 break-words tabular-nums", look.value)}>
              {value || EMPTY_VALUE}
            </p>
          </div>
        </CardContent>
      </Card>
    </li>
  );
}
