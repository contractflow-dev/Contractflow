import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  EContractSortField,
  EContractStatus,
  EContractType,
  ECurrencyCode,
  EPartyType,
  ESortOrder,
} from "@contractflow/contracts-schema";
import type { ContractListItem } from "@/services/contractApi";
import {
  contractSortOptions,
  useContractsList,
} from "../_hooks/use-contracts-list";
import { ContractsList } from "./contracts-screens";

const list = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
  counts: {} as Record<string, number | undefined>,
}));

vi.mock("../_hooks/use-contracts-list", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../_hooks/use-contracts-list")>()),
  useContractsList: vi.fn(() => list.state),
}));
vi.mock("../_hooks/use-contract-status-counts", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../_hooks/use-contract-status-counts")
  >()),
  useContractStatusCounts: vi.fn(() => list.counts),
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
    counterparties: [
      { companyName: "Bravo Energy Ltd", partyType: EPartyType.AWARDING },
    ],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  } as unknown as ContractListItem;
}

function page(data: ContractListItem[], totalItems = data.length) {
  return {
    data,
    meta: {
      totalItems,
      itemCount: data.length,
      itemsPerPage: 20,
      totalPages: Math.ceil(totalItems / 20),
      currentPage: 1,
    },
  };
}

function setState(state: Record<string, unknown>) {
  list.state = {
    searchInput: "",
    setSearchInput: vi.fn(),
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
    page: 1,
    setPage: vi.fn(),
    limit: 20,
    setLimit: vi.fn(),
    submitSearch: vi.fn(),
    clearSearch: vi.fn(),
    search: "",
    hasFilters: false,
    hasDropdownFilters: false,
    resetFilters: vi.fn(),
    clearFilters: vi.fn(),
    currentData: page([]),
    error: undefined,
    isFetching: false,
    isLoading: false,
    refetch: vi.fn(),
    ...state,
  };
}

function render(canViewArchived = true) {
  return renderToStaticMarkup(
    <ContractsList
      companyId="company-1"
      canViewArchived={canViewArchived}
      canCreateContracts={canViewArchived}
    />,
  );
}

describe("ContractsList", () => {
  beforeEach(() => {
    setState({});
    list.counts = {};
  });

  it("puts only the page title above the register card, then the card's title, New contract, filters and toolbar, in that order", () => {
    const markup = render();
    const heading = markup.search(/<h1[^>]*>Contract Register<\/h1>/);
    expect(heading).toBeGreaterThanOrEqual(0);
    // Everything else is inside the register's card, after the page title.
    const card = markup.indexOf('data-slot="card"');
    const cardTitle = markup.search(/<h2[^>]*>Contracts<\/h2>/);
    expect(card).toBeGreaterThan(heading);
    expect(cardTitle).toBeGreaterThan(card);
    expect(markup.slice(heading, card)).not.toContain("Manage and monitor");
    // New contract is its own page, not a dialog over the register.
    const link = markup.search(
      /<a[^>]*href="\/dashboards\/contracts\/new"[^>]*>(?:<svg[\s\S]*?<\/svg>)?New contract<\/a>/,
    );
    const search = markup.indexOf('role="search"');
    const filters = markup.indexOf('id="contract-status-filter"');
    expect(link).toBeGreaterThan(cardTitle);
    expect(search).toBeGreaterThan(link);
    expect(filters).toBeGreaterThan(search);
    expect(markup).not.toContain("aria-pressed");
    const linkTag = /<a[^>]*href="\/dashboards\/contracts\/new"[^>]*>/.exec(
      markup,
    )?.[0];
    expect(linkTag).not.toContain("aria-haspopup");
    expect(markup).not.toContain('role="dialog"');
    expect(markup).not.toContain("New draft contract");
  });

  it("offers New contract only to company administrators", () => {
    const markup = render(false);
    expect(markup).not.toContain("New contract");
  });

  it("links each contract's title to its detail page and shows its key facts", () => {
    setState({ currentData: page([contract()]) });
    const markup = render();

    // Both the narrow-screen cards and the table link the title.
    expect(
      markup.match(
        /<a[^>]*href="\/dashboards\/contracts\/c-1"[^>]*>Pipeline maintenance<\/a>/g,
      ),
    ).toHaveLength(2);
    expect(markup).toContain("CTR-001");
    expect(markup).toContain("Maintenance");
    expect(markup).toContain(">Active</span>");
    // 260,000,050 kobo, never shown as raw minor units.
    expect(markup).toMatch(/2[,.\s ]600[,.\s ]000[.,]50/);
    expect(markup).not.toContain("260000050");
    expect(markup).toMatch(/Feb 1, 2026|1 Feb 2026/);
    expect(markup).toMatch(/Dec 31, 2026|31 Dec 2026/);
    expect(markup).toContain(">Value</th>");
    expect(markup).toMatch(
      /<th[^>]*aria-sort="none"[^>]*><button[^>]*>Start date/,
    );
  });

  it("names the other parties to each contract, on cards and in the table", () => {
    setState({
      currentData: page([
        contract({
          counterparties: [
            { companyName: "Bravo Energy Ltd", partyType: EPartyType.AWARDING },
            { companyName: "Delta Supply", partyType: EPartyType.AWARDED },
          ],
        }),
        contract({ id: "c-2", counterparties: [] }),
      ]),
    });
    const markup = render();

    expect(markup).toContain(">Counterparty</th>");
    expect(markup).toContain(">Counterparty</dt>");
    expect(markup.match(/Bravo Energy Ltd/g)).toHaveLength(2);
    expect(markup).toContain("(Awarding)");
    expect(markup).toContain("Delta Supply");
    expect(markup).toContain("(Awarded)");
    // A contract no other company has joined yet says so.
    expect(markup.match(/>None yet</g)).toHaveLength(2);
  });

  it("shows the revised end date when there is one", () => {
    setState({
      currentData: page([contract({ revisedEndDate: "2027-03-31" })]),
    });
    expect(render()).toMatch(/Mar 31, 2027|31 Mar 2027/);
  });

  it("shows an archived contract as archived, opening read-only, with its restore action", () => {
    setState({
      includeDeleted: true,
      hasFilters: true,
      hasDropdownFilters: true,
      currentData: page([contract({ deletedAt: "2026-06-01T00:00:00.000Z" })]),
    });
    const markup = render();

    // It opens as read-only history; the API decides who may read it.
    expect(markup).toContain('href="/dashboards/contracts/c-1"');
    expect(markup).toContain(">Archived</span>");
    // The API lists no parties for archived contracts; don't claim "none".
    expect(markup).toContain(">Not shown<");
    expect(markup).not.toContain(">None yet<");
    expect(markup).toContain('<span class="sr-only">Actions</span></th>');
    expect(markup).toContain("Restore");
    // The archived dropdown shows what applies, with a way to clear it.
    expect(markup).toMatch(
      /<option[^>]*value="archived"[^>]*selected=""[^>]*>Archived only<\/option>/,
    );
    expect(markup).toContain(">Reset filters</button>");
  });

  it("gives every reader the status and type dropdowns, and the archived one only to administrators", () => {
    for (const admin of [true, false]) {
      const markup = render(admin);
      expect(markup).toContain('id="contract-status-filter"');
      expect(markup).toContain('id="contract-type-filter"');
      expect(markup.includes('id="contract-archived-filter"')).toBe(admin);
      expect(markup).not.toContain("Sort &amp; filter");
    }
  });

  it("tells a company with no contracts that it has none yet", () => {
    const markup = render();

    expect(markup).toContain("No contracts yet.");
    expect(markup).not.toContain("No contracts match");
    expect(markup).not.toContain(">Clear filters<");
    expect(markup).not.toContain("Rows per page");
  });

  it("describes the list for its reader: oversight for administrators, own roles for members", () => {
    const admin = render(true);
    expect(admin).toContain(
      "Manage and monitor the contracts your company is a party to.",
    );

    const member = render(false);
    expect(member).toContain("Contracts you hold a role on.");
    expect(member).not.toContain("contracts your company is a party to.");
    expect(member).toContain("No contracts yet.");
    expect(member).toContain(
      "Contracts appear here once a Company Administrator or workspace administrator gives you a role on them.",
    );
  });

  it("tells a search that nothing matches it, and offers to clear the search", () => {
    setState({ hasFilters: true, search: "zzz", searchInput: "zzz" });
    const markup = render();

    expect(markup).toContain("No contracts match “zzz”.");
    expect(markup).not.toContain("No contracts yet.");
    expect(markup.match(/>Clear search</g)).toHaveLength(1);
    // Search is not a filter: it doesn't count on the trigger.
    expect(markup).not.toMatch(/Sort &amp; filter<span/);
  });

  it("offers to clear every filter when a search also has others", () => {
    setState({
      hasFilters: true,
      search: "zzz",
      searchInput: "zzz",
      status: EContractStatus.DRAFT,
    });
    const markup = render();

    expect(markup).toContain(
      "Nothing matches this search with the filters you",
    );
    expect(markup.match(/>Clear filters</g)).toHaveLength(1);
  });

  it("says which status has no contracts, and offers all contracts", () => {
    setState({ hasFilters: true, status: EContractStatus.SUSPENDED });
    const markup = render();

    expect(markup).toContain("No suspended contracts.");
    expect(markup).toContain(">Show all contracts<");
    expect(markup).not.toContain("No contracts match");
  });

  it("says when there are no archived contracts, and offers those in use", () => {
    setState({ hasFilters: true, includeDeleted: true });
    const markup = render();

    expect(markup).toContain("No archived contracts.");
    expect(markup).toContain(">Show contracts in use<");
  });

  it("shows loading, then errors with a retry, never an empty state", () => {
    setState({ currentData: undefined, isLoading: true });
    const loading = render();
    expect(loading).toContain("Loading contracts…");
    expect(loading).not.toContain("No contracts");

    setState({
      currentData: undefined,
      error: { status: 500, data: { message: "Server unavailable." } },
    });
    const failed = render();
    // Server-side messages are never shown; the list's own message is.
    expect(failed).toContain("Unable to load contracts.");
    expect(failed).not.toContain("Server unavailable.");
    expect(failed).toContain(">Retry<");
    expect(failed).not.toContain("No contracts");
  });

  it("uses the server's pagination totals", () => {
    setState({ currentData: page([contract()], 45) });
    expect(render()).toMatch(/of 45/);
  });

  it("labels search as a search region, applied as the user types", () => {
    const markup = render();

    expect(markup).toContain('role="search"');
    expect(markup).toMatch(
      /<label[^>]*for="contract-search"[^>]*>Search contracts</,
    );
    expect(markup).toContain('type="search"');
    // No Search button: it applies once typing pauses, or on Enter.
    expect(markup).not.toMatch(/<button[^>]*type="submit"[^>]*>Search</);
  });
});

describe("contract sort options", () => {
  it("sort only by fields the API supports, in both directions where useful", () => {
    const supported = new Set<string>(Object.values(EContractSortField));
    for (const option of contractSortOptions) {
      expect(supported.has(option.sortBy), option.value).toBe(true);
    }
    const directions = (field: EContractSortField) =>
      contractSortOptions
        .filter((option) => option.sortBy === field)
        .map((option) => option.sortOrder)
        .sort();
    expect(directions(EContractSortField.START_DATE)).toEqual([
      ESortOrder.ASC,
      ESortOrder.DESC,
    ]);
    expect(directions(EContractSortField.END_DATE)).toEqual([
      ESortOrder.ASC,
      ESortOrder.DESC,
    ]);
    expect(new Set(contractSortOptions.map((o) => o.value)).size).toBe(
      contractSortOptions.length,
    );
  });
});

describe("useContractsList", () => {
  it("is the hook this screen uses", () => {
    // Guards the mock above from silently testing a different hook.
    expect(vi.isMockFunction(useContractsList)).toBe(true);
  });
});
