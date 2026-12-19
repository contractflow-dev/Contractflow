import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  EContractStatus,
  EContractType,
  ECurrencyCode,
  EPartyType,
} from "@contractflow/contracts-schema";
import type { ContractDetail as ContractDetailResponse } from "@/services/contractApi";
import { headingProblems } from "@/components/page-header/heading-outline";
import { useContractDetails } from "../_hooks/use-contract-details";
import { useContractsList } from "../_hooks/use-contracts-list";
import { ContractDetail, ContractsList } from "./contracts-screens";
import type { ContractSection } from "../contract-sections";

function renderSection(section: ContractSection) {
  return renderToStaticMarkup(
    <ContractDetail
      companyId="company-1"
      contractId="contract-1"
      section={section}
    />,
  );
}

vi.mock("../_hooks/use-contract-details", () => ({
  useContractDetails: vi.fn(),
}));

// The detail page reads activity deep-link targets from the URL (App Router).
const navigation = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => navigation.params,
}));

const sectionAccess = vi.hoisted(() => ({
  value: { roles: true, sites: true, signatories: true } as Record<
    "roles" | "sites" | "signatories",
    boolean | undefined
  >,
}));

vi.mock("../_hooks/use-contract-section-access", () => ({
  useContractSectionAccess: () => sectionAccess.value,
}));

vi.mock("./contract-role-assignment-management", () => ({
  ContractRoleAssignmentManagement: () => <div>Contract role assignments</div>,
}));

vi.mock("./contract-lifecycle-management", () => ({
  ContractLifecycleManagement: () => <div>Contract lifecycle management</div>,
}));
// Covered by its own tests.
vi.mock("./contract-archive", () => ({
  ArchivedContractNotice: () => null,
  RestoreContractButton: () => <button type="button">Restore</button>,
}));
// Covered by its own tests.
vi.mock("./contract-workspace-cards", () => ({
  ContractWorkspaceCards: ({ archived }: { archived: boolean }) => (
    <section>
      <h2>Workspaces</h2>
      {archived ? "Archived" : "Workspace cards"}
    </section>
  ),
}));

vi.mock("./create-contract-form", () => ({
  CreateContractWizard: () => <div>Create contract</div>,
}));

vi.mock("../_hooks/use-contracts-list", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../_hooks/use-contracts-list")>()),
  useContractsList: vi.fn(),
}));
vi.mock("../_hooks/use-contract-status-counts", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../_hooks/use-contract-status-counts")
  >()),
  useContractStatusCounts: () => ({}),
}));

vi.mock("./contract-signatory-management", () => ({
  ContractSignatoryManagement: () => <div>Contract signatory management</div>,
}));

vi.mock("./contract-site-management", () => ({
  ContractSiteManagement: () => <div>Contract site management</div>,
}));

vi.mock("@/hooks/use-user-time-zone", () => ({
  useUserTimeZone: () => "UTC",
}));

// Covered by its own tests.
vi.mock("@/features/contract-groups/components/contract-group-field", () => ({
  ContractGroupField: () => null,
}));

vi.mock("./contract-activity", () => ({
  ContractActivity: ({ contractId }: { contractId: string }) => (
    <section>Contract activity for {contractId}</section>
  ),
}));

const contractDetail: ContractDetailResponse = {
  contract: {
    id: "contract-1",
    referenceNumber: "CTR-001",
    title: "Test contract",
    description: "",
    contractType: Object.values(EContractType)[0],
    status: Object.values(EContractStatus)[0],
    lifecycleTemplateVersionId: null,
    originalValueMinor: "1000",
    currentValueMinor: "1000",
    currencyCode: ECurrencyCode.USD,
    retentionRateBps: 0,
    advancePaymentRateBps: 0,
    paymentTermsDays: 30,
    liquidatedDamagesPerDayMinor: "0",
    awardDate: "2026-01-01",
    startDate: "2026-01-01",
    endDate: "2026-12-31",
    revisedEndDate: "",
    defectsLiabilityDays: 0,
    timezone: "UTC",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  membership: {
    id: "membership-1",
    companyId: "company-1",
    partyType: Object.values(EPartyType)[0],
    signedAt: null,
  },
};

describe("ContractDetail query states", () => {
  const useContractDetailsMock = vi.mocked(useContractDetails);

  beforeEach(() => {
    navigation.params = new URLSearchParams();
    useContractDetailsMock.mockReturnValue({
      detail: contractDetail,
      error: undefined,
      isLoading: false,
      refetch: vi.fn(),
      parties: undefined,
      partiesError: { status: 500, data: {} },
      partiesLoading: false,
      history: undefined,
      historyError: { status: 500, data: {} },
      historyLoading: false,
      historyFetching: false,
      setHistoryPage: vi.fn(),
      setHistoryPageSize: vi.fn(),
      historyFilters: { status: "", fromDay: "", toDay: "" },
      historyRangeError: null,
      setHistoryFilters: vi.fn(),
      clearHistoryFilters: vi.fn(),
      refetchParties: vi.fn(),
      refetchHistory: vi.fn(),
    });
  });

  it("spaces the overview's header apart from its cards, and shows the workspaces once", () => {
    const markup = renderSection("overview");
    // 24px from the header to the content; the cards 16px apart.
    expect(markup).toMatch(
      /^<div class="space-y-6"><div class="flex flex-col items-start gap-2">/,
    );
    expect(markup).toContain('<div class="space-y-4">');
    expect(markup.match(/>Workspaces<\/h2>/g)).toHaveLength(1);
    expect(markup).toContain("Workspace cards");
  });

  it("shows each contract detail in its own card, with no card around them", () => {
    const markup = renderSection("overview");
    expect(markup).toMatch(
      /<section aria-labelledby="contract-details-heading"><h2[^>]*>Contract details<\/h2><ul/,
    );
    const details = markup.slice(
      markup.indexOf(">Contract details</h2>"),
      markup.indexOf(">Workspaces</h2>"),
    );
    const cards = details.split("<li").slice(1);
    const labels = cards.map((card) => /<p[^>]*>([^<]+)<\/p>/.exec(card)?.[1]);
    expect(cards.every((card) => card.includes('data-slot="card"'))).toBe(true);
    // The icons are decoration: each label says what the value is.
    expect(
      cards.every((card) => /<span aria-hidden="true"[^>]*><svg/.test(card)),
    ).toBe(true);
    expect(labels).toEqual([
      "Counterparty",
      "Original value",
      "Current value",
      "Award date",
      "Start date",
      "Original end date",
      "Revised end date",
    ]);
    // The two amounts are larger, the current one bolder than the original.
    const value = (label: string) =>
      new RegExp(`>${label}</p><p class="([^"]*)"`).exec(details)?.[1];
    expect(value("Original value")).toMatch(/text-lg.*font-normal/);
    expect(value("Current value")).toMatch(/text-lg.*font-semibold/);
    expect(details.match(/text-lg/g)).toHaveLength(2);
    // Only the current value's card is filled.
    expect(
      cards.map((card) => /[" ]\[--card:var\(--navy\)\]/.test(card)),
    ).toEqual([false, false, true, false, false, false, false]);
    // Amber marks a revised date, never the lack of one.
    expect(details).not.toContain("bg-warning-soft");
  });

  it("names the other company on the contract, not your own", () => {
    const base = useContractDetailsMock({
      companyId: "company-1",
      contractId: "contract-1",
    });
    const overview = (
      changes: Partial<ReturnType<typeof useContractDetails>>,
    ) => {
      useContractDetailsMock.mockReturnValue({ ...base, ...changes });
      return renderSection("overview");
    };
    const own = {
      id: "party-1",
      companyId: "company-1",
      companyName: "Own Company",
      partyType: EPartyType.AWARDING,
      signedAt: null,
    };
    const other = {
      ...own,
      id: "party-2",
      companyId: "company-2",
      companyName: "Delta Marine",
      partyType: EPartyType.AWARDED,
    };

    const named = overview({ parties: [own, other], partiesError: undefined });
    expect(named).toMatch(
      />Counterparty<\/p><p[^>]*>Delta Marine <span[^>]*>\(Awarded\)<\/span>/,
    );
    expect(named).not.toContain("Own Company");

    expect(overview({ parties: [own], partiesError: undefined })).toMatch(
      />Counterparty<\/p><p[^>]*>None yet</,
    );
    expect(
      overview({
        parties: undefined,
        partiesError: undefined,
        partiesLoading: true,
      }),
    ).toMatch(/>Counterparty<\/p><p[^>]*>Loading…</);
    // A failure isn't shown as "None yet".
    expect(overview({})).toMatch(
      />Counterparty<\/p><p[^>]*>Couldn’t be loaded</,
    );
  });

  it("offers the status history's filters, and says when nothing matches them", () => {
    useContractDetailsMock.mockReturnValue({
      ...useContractDetailsMock({
        companyId: "company-1",
        contractId: "contract-1",
      }),
      historyError: undefined,
      historyLoading: false,
      history: {
        data: [],
        meta: {
          totalItems: 0,
          itemCount: 0,
          itemsPerPage: 10,
          totalPages: 0,
          currentPage: 1,
        },
      },
      historyFilters: {
        status: EContractStatus.SUSPENDED,
        fromDay: "2026-03-01",
        toDay: "",
      },
    } as unknown as ReturnType<typeof useContractDetails>);

    const markup = renderSection("history");

    // Status and the date range, both applied, in one dropdown.
    expect(markup).toMatch(/Filters<span[^>]*>2<span[^>]*> active/);
    expect(markup).not.toContain("aria-pressed");
    expect(markup).toContain("No status changes match these filters.");
    expect(markup).toContain(">Clear filters<");
    expect(markup).not.toContain("No status changes have been recorded.");
  });

  it("shows independent errors for failed parties and history requests", () => {
    const parties = renderSection("parties");
    const history = renderSection("history");

    expect(parties).toContain("Unable to load contract parties.");
    expect(parties).not.toContain("No party details are available.");
    expect(history).toContain("Unable to load status history.");
    expect(history).not.toContain("No status changes have been recorded.");
    // Each failed table offers its own Retry.
    expect(parties).toContain(">Retry</button>");
    expect(history).toContain(">Retry</button>");
    // Activity has its own page, apart from the status history.
    const activity = renderSection("activity");
    expect(activity).toContain("Contract activity for contract-1");
    expect(activity).not.toContain("Status history");
    expect(history).not.toContain("Contract activity for");
    expect(parties).not.toContain("Contract activity for");
    // Each section shows only its own content.
    expect(parties).not.toContain("Unable to load status history.");
    expect(history).not.toContain("Unable to load contract parties.");
  });

  it("shows loading states for parties and history independently", () => {
    useContractDetailsMock.mockReturnValue({
      detail: contractDetail,
      error: undefined,
      isLoading: false,
      refetch: vi.fn(),
      parties: undefined,
      partiesError: undefined,
      partiesLoading: true,
      history: undefined,
      historyError: undefined,
      historyLoading: true,
      historyFetching: true,
      setHistoryPage: vi.fn(),
      setHistoryPageSize: vi.fn(),
      historyFilters: { status: "", fromDay: "", toDay: "" },
      historyRangeError: null,
      setHistoryFilters: vi.fn(),
      clearHistoryFilters: vi.fn(),
      refetchParties: vi.fn(),
      refetchHistory: vi.fn(),
    });

    const parties = renderSection("parties");
    const history = renderSection("history");

    expect(parties).toContain("Loading parties…");
    expect(parties).not.toContain("No party details are available.");
    expect(history).toContain("Loading status history…");
    expect(history).not.toContain("No status changes have been recorded.");
  });

  it("formats the contract value in its currency and dates as calendar days", () => {
    useContractDetailsMock.mockReturnValue({
      detail: {
        ...contractDetail,
        contract: {
          ...contractDetail.contract,
          originalValueMinor: "250000000",
          currentValueMinor: "260000050",
          currencyCode: ECurrencyCode.EUR,
          endDate: "2026-12-31",
          status: EContractStatus.SUSPENDED,
        },
      },
      error: undefined,
      isLoading: false,
      refetch: vi.fn(),
      parties: [],
      partiesError: undefined,
      partiesLoading: false,
      history: {
        data: [
          {
            id: "history-1",
            fromStatus: "draft",
            toStatus: "active",
            reason: "Mobilised",
            changedAt: "2026-02-01T09:30:00.000Z",
          },
        ],
        meta: {
          totalItems: 1,
          itemCount: 1,
          itemsPerPage: 10,
          totalPages: 1,
          currentPage: 1,
        },
      },
      historyError: undefined,
      historyLoading: false,
      historyFetching: false,
      setHistoryPage: vi.fn(),
      setHistoryPageSize: vi.fn(),
      historyFilters: { status: "", fromDay: "", toDay: "" },
      historyRangeError: null,
      setHistoryFilters: vi.fn(),
      clearHistoryFilters: vi.fn(),
      refetchParties: vi.fn(),
      refetchHistory: vi.fn(),
    } as unknown as ReturnType<typeof useContractDetails>);

    const markup = renderSection("overview");
    const history = renderSection("history");

    // 250,000,000 euro cents, never shown in NGN or as raw minor units.
    expect(markup).toMatch(/2[,.\s\u00a0]500[,.\s\u00a0]000/);
    expect(markup).not.toContain("250000000");
    expect(markup).toContain("€");
    expect(markup).toMatch(/Dec 31, 2026|31 Dec 2026/);
    // The header's status shows on every section.
    expect(markup).toContain('data-status="suspended"');
    expect(markup).toContain(">Suspended</span>");
    expect(history).toContain(">Draft</span>");
    expect(history).toContain(">Active</span>");
    expect(history).not.toContain(">draft<");
  });
});

describe("contract screen headings", () => {
  it("gives the contract detail one <h1>, the contract title, with nested sections", () => {
    vi.mocked(useContractDetails).mockReturnValue({
      detail: contractDetail,
      error: undefined,
      isLoading: false,
      refetch: vi.fn(),
      parties: [],
      partiesError: undefined,
      partiesLoading: false,
      history: {
        data: [],
        meta: {
          totalItems: 0,
          itemCount: 0,
          itemsPerPage: 20,
          totalPages: 0,
          currentPage: 1,
        },
      },
      historyError: undefined,
      historyLoading: false,
      historyFetching: false,
      setHistoryPage: vi.fn(),
      setHistoryPageSize: vi.fn(),
      historyFilters: { status: "", fromDay: "", toDay: "" },
      historyRangeError: null,
      setHistoryFilters: vi.fn(),
      clearHistoryFilters: vi.fn(),
      refetchParties: vi.fn(),
      refetchHistory: vi.fn(),
    } as unknown as ReturnType<typeof useContractDetails>);

    for (const section of [
      "overview",
      "parties",
      "roles",
      "sites",
      "signatories",
      "activity",
      "history",
    ] as const) {
      const markup = renderSection(section);
      expect(markup, section).toMatch(
        new RegExp(
          String.raw`<h1[^>]*>\s*${contractDetail.contract.title}\s*</h1>`,
        ),
      );
      expect(headingProblems(markup), section).toEqual([]);
    }
  });

  it("gives the contract register one <h1> before its sections", () => {
    vi.mocked(useContractsList).mockReturnValue({
      searchInput: "",
      setSearchInput: vi.fn(),
      status: "",
      setStatus: vi.fn(),
      includeDeleted: false,
      setIncludeDeleted: vi.fn(),
      sort: "newest",
      setSort: vi.fn(),
      sortBy: "createdAt",
      sortOrder: "DESC",
      toggleSort: vi.fn(),
      clearSearch: vi.fn(),
      search: "",
      page: 1,
      setPage: vi.fn(),
      limit: 20,
      setLimit: vi.fn(),
      submitSearch: vi.fn(),
      hasFilters: false,
      clearFilters: vi.fn(),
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
      error: undefined,
      isFetching: false,
      isLoading: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useContractsList>);

    const markup = renderToStaticMarkup(
      <ContractsList
        companyId="company-1"
        canViewArchived
        canCreateContracts
      />,
    );

    expect(markup).toMatch(/<h1[^>]*>Contract Register<\/h1>/);
    expect(markup).toMatch(/<h2[^>]*>Contracts<\/h2>/);
    expect(headingProblems(markup)).toEqual([]);
    // The archived filter's labelled checkbox is covered, opened, in
    // contracts-list.form.test.tsx: it lives in the More filters popover.
  });
});
