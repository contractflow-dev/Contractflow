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
import type { ContractListItem } from "@/services/contractApi";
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
vi.mock("@/features/contract-groups/components/add-to-group-dialog", () => ({
  AddToGroupDialog: ({
    open,
    contracts,
    onAdded,
  }: {
    open: boolean;
    contracts: Array<{ id: string; referenceNumber: string }>;
    onAdded?: (added: Array<{ id: string }>) => void;
  }) =>
    open ? (
      <div role="dialog" aria-label="Add to group">
        {contracts.map(({ referenceNumber }) => referenceNumber).join(", ")}
        <button type="button" onClick={() => onAdded?.([contracts[0]])}>
          Finish
        </button>
      </div>
    ) : null,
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
    parentContractId: null,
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

const rows = () => [
  contract(),
  contract({ id: "c-2", referenceNumber: "CTR-002", title: "Jetty works" }),
];
const page = (currentPage: number) => ({
  data: rows(),
  meta: {
    totalItems: 40,
    itemCount: 2,
    itemsPerPage: 20,
    totalPages: 2,
    currentPage,
  },
});
// The desktop table; phone cards carry the same checkboxes.
const box = (name: string) =>
  within(screen.getByRole("table", { name: "Contracts" })).getByRole(
    "checkbox",
    { name },
  );

beforeEach(() => {
  setState({ currentData: page(1) });
  mocks.counts = {};
});
afterEach(cleanup);

describe("contract register selection", () => {
  it("lets an administrator tick contracts and add them to a group", async () => {
    const user = setup();
    expect(
      screen.getByText("Tick contracts to add them to a group together."),
    ).toBeTruthy();
    // Shown from the start, so ticking doesn't move the table.
    const addButton = screen.getByRole("button", { name: "Add to group" });
    expect(addButton.hasAttribute("disabled")).toBe(true);

    await user.click(box("Select CTR-001"));
    await user.click(box("Select CTR-002"));
    const bar = screen.getByRole("region", { name: "Selected contracts" });
    expect(within(bar).getByText("2 selected")).toBeTruthy();

    await user.click(within(bar).getByRole("button", { name: "Add to group" }));
    const dialog = screen.getByRole("dialog", { name: "Add to group" });
    expect(dialog.textContent).toContain("CTR-001, CTR-002");

    // Added contracts drop out of the selection; the rest stay ticked.
    await user.click(within(dialog).getByRole("button", { name: "Finish" }));
    expect(box("Select CTR-001").getAttribute("aria-checked")).toBe("false");
    expect(box("Select CTR-002").getAttribute("aria-checked")).toBe("true");
  });

  it("clears the selection on another page", async () => {
    const user = userEvent.setup({ delay: null });
    const register = (
      <ContractsList companyId="company-1" canViewArchived canCreateContracts />
    );
    const { rerender } = render(register);
    await user.click(box("Select CTR-001"));
    expect(screen.getByText("1 selected")).toBeTruthy();

    // Same register, next page: nothing ticked.
    setState({ currentData: page(2) });
    rerender(
      <ContractsList
        companyId="company-1"
        canViewArchived
        canCreateContracts
      />,
    );
    expect(screen.queryByText("1 selected")).toBeNull();
    expect(box("Select CTR-001").getAttribute("aria-checked")).toBe("false");
  });

  it("offers members no selection", () => {
    setup(false);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(
      screen.queryByText("Tick contracts to add them to a group together."),
    ).toBeNull();
  });

  it("offers no selection among archived contracts", () => {
    setState({ currentData: page(1), includeDeleted: true });
    setup();
    expect(
      screen.queryByRole("checkbox", { name: "Select CTR-001" }),
    ).toBeNull();
  });
});
