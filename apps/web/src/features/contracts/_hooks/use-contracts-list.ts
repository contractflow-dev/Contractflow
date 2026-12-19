"use client";

import { useState } from "react";
import { useSearchTerm } from "@/hooks/use-search-term";
import {
  EContractSortField,
  EContractStatus,
  EContractType,
  ESortOrder,
} from "@contractflow/contracts-schema";
import { useKeepPageInRange, usePagination } from "@/hooks/use-pagination";
import { useGetContractsQuery } from "@/services/contractApi";

export const contractSortOptions = [
  {
    value: "newest",
    label: "Newest first",
    sortBy: EContractSortField.CREATED_AT,
    sortOrder: ESortOrder.DESC,
  },
  {
    value: "oldest",
    label: "Oldest first",
    sortBy: EContractSortField.CREATED_AT,
    sortOrder: ESortOrder.ASC,
  },
  {
    value: "reference",
    label: "Reference (A–Z)",
    sortBy: EContractSortField.REFERENCE_NUMBER,
    sortOrder: ESortOrder.ASC,
  },
  {
    value: "reference-desc",
    label: "Reference (Z–A)",
    sortBy: EContractSortField.REFERENCE_NUMBER,
    sortOrder: ESortOrder.DESC,
  },
  {
    value: "title",
    label: "Title (A–Z)",
    sortBy: EContractSortField.TITLE,
    sortOrder: ESortOrder.ASC,
  },
  {
    value: "title-desc",
    label: "Title (Z–A)",
    sortBy: EContractSortField.TITLE,
    sortOrder: ESortOrder.DESC,
  },
  // The API orders statuses by lifecycle: draft, active, suspended, completed.
  {
    value: "status",
    label: "Status (draft to completed)",
    sortBy: EContractSortField.STATUS,
    sortOrder: ESortOrder.ASC,
  },
  {
    value: "status-desc",
    label: "Status (completed to draft)",
    sortBy: EContractSortField.STATUS,
    sortOrder: ESortOrder.DESC,
  },
  {
    value: "start-date",
    label: "Start date (earliest)",
    sortBy: EContractSortField.START_DATE,
    sortOrder: ESortOrder.ASC,
  },
  {
    value: "start-date-latest",
    label: "Start date (latest)",
    sortBy: EContractSortField.START_DATE,
    sortOrder: ESortOrder.DESC,
  },
  {
    value: "end-date",
    label: "End date (soonest)",
    sortBy: EContractSortField.END_DATE,
    sortOrder: ESortOrder.ASC,
  },
  {
    value: "end-date-latest",
    label: "End date (latest)",
    sortBy: EContractSortField.END_DATE,
    sortOrder: ESortOrder.DESC,
  },
] as const;

type ContractSortValue = (typeof contractSortOptions)[number]["value"];

/** The sort option for a column and direction, if the API offers it. */
function sortOptionFor(sortBy: EContractSortField, sortOrder: ESortOrder) {
  return contractSortOptions.find(
    (option) => option.sortBy === sortBy && option.sortOrder === sortOrder,
  );
}

/**
 * The contract register's server-side query: search, status, archived
 * contracts, sort and page. `canViewArchived` is the server's
 * canManageCompany; the API also refuses archived contracts to others.
 */
export function useContractsList(
  companyId: string,
  {
    canViewArchived,
    assignedToMe = false,
    initialStatus = "",
  }: {
    canViewArchived: boolean;
    /** Only contracts the signed-in user holds a role on (My contracts). */
    assignedToMe?: boolean;
    /** The status filter to open with, such as from a link. */
    initialStatus?: EContractStatus | "";
  },
) {
  const [status, setStatusValue] = useState<EContractStatus | "">(
    initialStatus,
  );
  const [contractType, setContractTypeValue] = useState<EContractType | "">("");
  const [includeDeletedValue, setIncludeDeletedValue] = useState(false);
  const includeDeleted = canViewArchived && includeDeletedValue;
  const [sort, setSortValue] = useState<ContractSortValue>("newest");
  const { page, limit, setPage, setLimit, resetPage } = usePagination();
  // The search applies once typing pauses, or at once on Enter or Clear
  // (useSearchTerm). A new term restarts at page 1.
  const searchBox = useSearchTerm(resetPage);
  const search = searchBox.term;
  const searchInput = searchBox.input;
  const setSearchInput = searchBox.setInput;
  const sortOption =
    contractSortOptions.find((option) => option.value === sort) ??
    contractSortOptions[0];
  const query = useGetContractsQuery({
    companyId,
    search: search || undefined,
    status: status || undefined,
    contractType: contractType || undefined,
    includeDeleted,
    assignedToMe: assignedToMe || undefined,
    sortBy: sortOption.sortBy,
    sortOrder: sortOption.sortOrder,
    page,
    limit,
  });
  useKeepPageInRange(query.currentData?.meta, setPage);

  // Enter applies what is typed straight away.
  const submitSearch = searchBox.submit;

  const hasFilters = Boolean(
    search || status || contractType || includeDeleted,
  );

  function clearFilters() {
    searchBox.clear();
    setStatusValue("");
    setContractTypeValue("");
    setIncludeDeletedValue(false);
    resetPage();
  }

  /** Whether a dropdown filter applies; the search is not one of them. */
  const hasDropdownFilters = Boolean(status || contractType || includeDeleted);

  /** Puts every dropdown filter back to "all", keeping the search. */
  function resetFilters() {
    setStatusValue("");
    setContractTypeValue("");
    setIncludeDeletedValue(false);
    resetPage();
  }

  function setStatus(value: EContractStatus | "") {
    setStatusValue(value);
    resetPage();
  }

  function setContractType(value: EContractType | "") {
    setContractTypeValue(value);
    resetPage();
  }

  function setIncludeDeleted(value: boolean) {
    setIncludeDeletedValue(value);
    resetPage();
  }

  const clearSearch = searchBox.clear;

  /**
   * For a sortable column header: sorts by that column ascending, or flips
   * the direction when the table is already sorted by it.
   */
  function toggleSort(sortBy: EContractSortField) {
    const sortOrder =
      sortOption.sortBy === sortBy && sortOption.sortOrder === ESortOrder.ASC
        ? ESortOrder.DESC
        : ESortOrder.ASC;
    const option = sortOptionFor(sortBy, sortOrder);
    if (!option) return;
    setSortValue(option.value);
    resetPage();
  }

  function setSort(value: string) {
    const option = contractSortOptions.find(
      (candidate) => candidate.value === value,
    );
    if (!option) return;
    setSortValue(option.value);
    resetPage();
  }

  return {
    ...query,
    searchInput,
    setSearchInput,
    status,
    setStatus,
    contractType,
    setContractType,
    includeDeleted,
    setIncludeDeleted,
    sort,
    setSort,
    /** The column and direction the results are sorted by. */
    sortBy: sortOption.sortBy,
    sortOrder: sortOption.sortOrder,
    toggleSort,
    page,
    setPage,
    limit,
    setLimit,
    submitSearch,
    clearSearch,
    /** The search the current results are for (after the typing pause). */
    search,
    hasFilters,
    clearFilters,
    hasDropdownFilters,
    resetFilters,
  };
}
