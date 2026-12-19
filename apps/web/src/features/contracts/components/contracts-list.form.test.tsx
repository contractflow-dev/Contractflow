// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  EContractSortField,
  EContractStatus,
  EContractType,
  ECurrencyCode,
  ESortOrder,
} from "@contractflow/contracts-schema";
import { humanizeEnumValue } from "@/lib/format";
import type { ContractListItem } from "@/services/contractApi";
import { contractSortOptions } from "../_hooks/use-contracts-list";
import { ContractsList } from "./contracts-screens";

vi.setConfig({ testTimeout: 20_000 });
// jsdom has no PointerEvent, which Base UI's checkbox creates on click.
window.PointerEvent ??= MouseEvent as unknown as typeof PointerEvent;

const mocks = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
  counts: {} as Record<string, number | undefined>,
}));

vi.mock("../_hooks/use-contracts-list", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../_hooks/use-contracts-list")>()),
  useContractsList: vi.fn(() => mocks.state),
}));
vi.mock("../_hooks/use-contract-status-counts", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../_hooks/use-contract-status-counts")
  >()),
  useContractStatusCounts: vi.fn(() => mocks.counts),
}));
vi.mock("./contract-lifecycle-management", () => ({
  ContractLifecycleManagement: () => null,
}));
vi.mock("@/services/contractApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/contractApi")>()),
  useRestoreContractMutation: () => [vi.fn(), { isLoading: false }],
}));

function contract(overrides: Partial<ContractListItem> = {}): ContractListItem {
  return {
    id: "c-1",
    referenceNumber: "CTR-001",
    title: "Pipeline maintenance",
    description: "",
    contractType: EContractType.MAINTENANCE,
    status: EContractStatus.ACTIVE,
    originalValueMinor: "250000000",
    currentValueMinor: "260000050",
    currencyCode: ECurrencyCode.NGN,
    awardDate: "2026-01-01",
    startDate: "2026-02-01",
    endDate: "2026-12-31",
    revisedEndDate: null,
    deletedAt: null,
    counterparties: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  } as unknown as ContractListItem;
}

function setState(state: Record<string, unknown> = {}) {
  mocks.state = {
    searchInput: "",
    setSearchInput: vi.fn(),
    search: "",
    status: "",
    setStatus: vi.fn(),
    contractType: "",
    setContractType: vi.fn(),
    includeDeleted: false,
    setIncludeDeleted: vi.fn(),
    sort: "newest",
    setSort: vi.fn(),
    sortBy: EContractSortField.CREATED_AT,
    sortOrder: ESortOrder.DESC,
    toggleSort: vi.fn(),
    setPage: vi.fn(),
    setLimit: vi.fn(),
    submitSearch: vi.fn((event: Event) => event.preventDefault()),
    clearSearch: vi.fn(),
    hasFilters: false,
    clearFilters: vi.fn(),
    hasDropdownFilters: false,
    resetFilters: vi.fn(),
    currentData: {
      data: [contract()],
      meta: {
        totalItems: 1,
        itemCount: 1,
        itemsPerPage: 20,
        totalPages: 1,
        currentPage: 1,
      },
    },
    error: undefined,
    isFetching: false,
    isLoading: false,
    refetch: vi.fn(),
    ...state,
  };
}

function setup(canManage = true) {
  const user = userEvent.setup({ delay: null });
  render(
    <ContractsList
      companyId="company-1"
      canViewArchived={canManage}
      canCreateContracts={canManage}
    />,
  );
  return user;
}

const select = (label: string) =>
  screen.getByLabelText<HTMLSelectElement>(label);
const optionLabels = (label: string) =>
  [...select(label).options].map((option) => option.textContent);
const table = () => screen.getByRole("table", { name: "Contracts" });

beforeEach(() => {
  setState();
  mocks.counts = {};
});
afterEach(cleanup);

describe("contract register filters", () => {
  it("shows each filter as its own dropdown, in the row with search", () => {
    setup();
    const search = screen.getByRole("searchbox", { name: "Search contracts" });
    for (const label of ["Status", "Type", "Archived", "Sort"]) {
      expect(select(label).tagName).toBe("SELECT");
      // After the search, as in the toolbar's reading order.
      expect(
        search.compareDocumentPosition(select(label)) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
    // No menu to open first.
    expect(screen.queryByRole("button", { name: /^Sort & filter/ })).toBeNull();
  });

  it("offers the contract statuses, with the applied one selected", () => {
    setState({ status: EContractStatus.DRAFT });
    setup();
    expect(optionLabels("Status")).toEqual([
      "All statuses",
      "Active",
      "Draft",
      "Suspended",
      "Completed",
    ]);
    expect(select("Status").value).toBe(EContractStatus.DRAFT);
  });

  it("shows the API's counts, and none where the API hasn't answered", () => {
    mocks.counts = { "": 12, [EContractStatus.ACTIVE]: 7 };
    setup();
    const labels = optionLabels("Status");
    expect(labels).toContain("All statuses (12)");
    expect(labels).toContain("Active (7)");
    // No count is made up for statuses the API hasn't counted yet.
    expect(labels).toContain("Draft");
  });

  it("applies each filter as soon as it is picked", async () => {
    const user = setup();

    await user.selectOptions(select("Status"), EContractStatus.ACTIVE);
    expect(mocks.state.setStatus).toHaveBeenCalledWith(EContractStatus.ACTIVE);

    expect(optionLabels("Type")).toEqual([
      "All types",
      ...Object.values(EContractType).map(humanizeEnumValue),
    ]);
    await user.selectOptions(select("Type"), EContractType.SERVICE);
    expect(mocks.state.setContractType).toHaveBeenCalledWith(
      EContractType.SERVICE,
    );

    await user.selectOptions(select("Archived"), "archived");
    expect(mocks.state.setIncludeDeleted).toHaveBeenCalledWith(true);
  });

  it("sorts from a dropdown on phones, where the cards have no headers", async () => {
    const user = setup();
    const sort = select("Sort");
    expect(sort.closest(".md\\:hidden")).toBeTruthy();
    expect([...sort.options].map((option) => option.value)).toEqual(
      contractSortOptions.map((option) => option.value),
    );
    await user.selectOptions(sort, "title");
    expect(mocks.state.setSort).toHaveBeenCalledWith("title");
  });
});

describe("contract register toolbar", () => {
  it("labels the search and clears it with its own button", async () => {
    setState({ searchInput: "jetty", search: "jetty" });
    const user = setup();

    expect(
      screen.getByRole("searchbox", { name: "Search contracts" }),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Clear search" }));
    expect(mocks.state.clearSearch).toHaveBeenCalledOnce();
  });

  it("keeps the ✕ in the box, idle while the search is empty", () => {
    setup();
    const clear = screen.getByRole("button", { name: "Clear search" });
    expect(clear.hasAttribute("disabled")).toBe(true);
  });

  it("resets the dropdown filters with its own button, shown only when one applies", async () => {
    // A search alone: the box's own ✕ clears it, so no second button.
    setState({ search: "jetty", hasFilters: true });
    setup();
    expect(screen.queryByRole("button", { name: "Reset filters" })).toBeNull();
    cleanup();

    setState({
      search: "jetty",
      includeDeleted: true,
      hasFilters: true,
      hasDropdownFilters: true,
    });
    const user = setup();
    await user.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(mocks.state.resetFilters).toHaveBeenCalledOnce();
    // The search stays.
    expect(mocks.state.clearSearch).not.toHaveBeenCalled();
    expect(mocks.state.clearFilters).not.toHaveBeenCalled();
  });

  it("puts the search and the filters on one line on wide screens, the search filling the rest", () => {
    setup();
    const search = screen.getByRole("search", { name: "Contracts" });
    const filters = select("Status").closest("div.grid")!;
    const row = search.parentElement!;
    expect(filters.parentElement).toBe(row);
    expect(row.className).toContain("xl:flex-row");
    expect(search.className).toContain("xl:flex-1");
    expect(filters.className).toContain("xl:flex-nowrap");
  });
});

describe("contract register table", () => {
  it("sorts by a column from its header, announcing the current order", async () => {
    setState({
      sortBy: EContractSortField.START_DATE,
      sortOrder: ESortOrder.ASC,
    });
    const user = setup();

    const startDate = within(table()).getByRole("columnheader", {
      name: /Start date/,
    });
    expect(startDate.getAttribute("aria-sort")).toBe("ascending");
    expect(
      within(table())
        .getByRole("columnheader", { name: /End date/ })
        .getAttribute("aria-sort"),
    ).toBe("none");
    // Counterparty and Value can't be sorted by the API, so they aren't.
    expect(
      within(
        within(table()).getByRole("columnheader", { name: "Value" }),
      ).queryByRole("button"),
    ).toBeNull();

    await user.click(within(startDate).getByRole("button"));
    expect(mocks.state.toggleSort).toHaveBeenCalledWith(
      EContractSortField.START_DATE,
    );
    await user.click(within(table()).getByRole("button", { name: "Status" }));
    expect(mocks.state.toggleSort).toHaveBeenLastCalledWith(
      EContractSortField.STATUS,
    );
  });

  it("right-aligns money in tabular figures", () => {
    setup();
    // The first cell is the row's checkbox, for administrators.
    const value = within(table()).getAllByRole("cell")[3];
    expect(value.className).toContain("text-end");
    expect(value.className).toContain("tabular-nums");
  });

  it("opens a row's actions from its own menu, with links to the contract", async () => {
    const user = setup();

    const [, desktopMenu] = screen.getAllByRole("button", {
      name: "Actions for CTR-001 · Pipeline maintenance",
    });
    await user.click(desktopMenu);
    const menu = await screen.findByRole("menu");
    const items = within(menu).getAllByRole("menuitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "View contract",
      "View parties",
      "View status history",
    ]);
    expect(items.map((item) => item.getAttribute("href"))).toEqual([
      "/dashboards/contracts/c-1",
      "/dashboards/contracts/c-1/parties",
      "/dashboards/contracts/c-1/history",
    ]);
  });
});

describe("contract register permissions and states", () => {
  it("offers New contract and the archived filter only to company administrators", async () => {
    setup(false);
    expect(screen.queryByRole("link", { name: /New contract/ })).toBeNull();
    expect(screen.queryByLabelText("Archived")).toBeNull();
    cleanup();

    setup(true);
    expect(
      screen.getByRole("link", { name: /New contract/ }).getAttribute("href"),
    ).toBe("/dashboards/contracts/new");
  });

  it("offers an administrator New contract from the empty register too", () => {
    setState({
      currentData: {
        data: [],
        meta: {
          totalItems: 0,
          itemCount: 0,
          itemsPerPage: 20,
          totalPages: 0,
          currentPage: 1,
        },
      },
    });
    setup();
    expect(screen.getByText("No contracts yet.")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: /New contract/ })).toHaveLength(
      2,
    );
  });

  it("shows skeleton rows while loading, announced once", () => {
    setState({ currentData: undefined, isLoading: true });
    setup();
    expect(
      screen.getByRole("status", { name: "Loading contracts…" }),
    ).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("retries a failed load", async () => {
    setState({
      currentData: undefined,
      error: { status: 500, data: { message: "Server unavailable." } },
    });
    const user = setup();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(mocks.state.refetch).toHaveBeenCalledOnce();
    expect(screen.queryByText(/No contracts/)).toBeNull();
  });
});
