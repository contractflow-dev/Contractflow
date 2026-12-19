import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ECompanyRole,
  ECompanyStatus,
  ECompanyUserStatus,
  ECountryCode,
  ECurrencyCode,
  EContractStatus,
} from "@contractflow/contracts-schema";
import type { ICompanyDashboardResponse } from "@contractflow/contracts-schema";
import {
  headingOutline,
  headingProblems,
} from "@/components/page-header/heading-outline";
import { CompanyDashboardView, greetingFor } from "./company-dashboard-view";

const mocks = vi.hoisted(() => ({
  getDashboard: vi.fn(),
  getCurrentUser: vi.fn(),
  getProgress: vi.fn(),
  verifiedAt: new Date("2026-01-01T00:00:00Z") as Date | null,
}));

vi.mock("@/features/companies/CompanyAdminShell", () => ({
  CompanyAdminShell: ({
    children,
  }: {
    children: (access: {
      company: {
        id: string;
        name: string;
        email: string;
        verifiedAt: Date | null;
      };
      membership: { canManageCompany: boolean };
    }) => ReactNode;
  }) =>
    children({
      company: {
        id: "company-1",
        name: "Acme Works",
        email: "office@acme.example",
        verifiedAt: mocks.verifiedAt,
      },
      membership: { canManageCompany: true },
    }),
}));

vi.mock("@/services/companiesApi", () => ({
  useResendCompanyVerificationEmailMutation: () => [
    vi.fn(),
    { isLoading: false },
  ],
}));

vi.mock("@/features/companies", () => ({
  useGetCompanyDashboardQuery: mocks.getDashboard,
}));

// Covered by its own tests; here it only needs to stay out of the way.
vi.mock(
  "@/features/contracts/components/incoming-contract-invitations",
  () => ({
    IncomingContractInvitations: () => null,
  }),
);

vi.mock("@/services/deliveryApi", () => ({
  useGetCompanyContractProgressQuery: mocks.getProgress,
}));

vi.mock("@/services/authApi", () => ({
  useGetCurrentUserQuery: mocks.getCurrentUser,
}));

const dashboard: ICompanyDashboardResponse = {
  company: {
    id: "company-1",
    name: "Acme Works",
    legalName: "Acme Works Limited",
    registrationNumber: "REG-1",
    taxIdentificationNumber: "TAX-1",
    email: "admin@example.com",
    phoneNumber: "+10000000000",
    website: "",
    addressLine1: "1 Test Street",
    addressLine2: "",
    city: "Test City",
    stateRegion: "Test Region",
    postalCode: "00000",
    countryCode: ECountryCode.US,
    defaultCurrencyCode: ECurrencyCode.USD,
    status: ECompanyStatus.ACTIVE,
    verifiedAt: null,
  },
  membership: {
    id: "membership-1",
    companyId: "company-1",
    companyRole: ECompanyRole.COMPANY_ADMIN,
    status: ECompanyUserStatus.ACTIVE,
    canManageCompany: true,
  },
  expiryWindowDays: 30,
  portfolioHealth: {
    stalledAfterDays: 14,
    stalledContractCount: 2,
    nonCompliantContractorCount: 1,
    overduePaymentCount: 3,
  },
  departments: {
    complianceAttentionCount: 4,
    contractsNeedingAttentionCount: 5,
    openIncidentCount: 6,
    invoicesDueSoonCount: 7,
    dueWindowDays: 30,
  },
  summary: {
    activeMembershipCount: 1,
    pendingInvitationCount: 0,
    totalContractCount: 2,
    activeContractCount: 1,
    expiringContractCount: 1,
  },
  expiringContracts: [
    {
      id: "contract-1",
      referenceNumber: "CTR-001",
      title: "Site services agreement",
      status: EContractStatus.ACTIVE,
      endDate: "2999-01-01",
      updatedAt: "2026-10-21T10:00:00.000Z",
    },
  ],
  recentlyUpdatedContracts: [
    {
      id: "contract-2",
      referenceNumber: "CTR-002",
      title: "Equipment supply",
      status: EContractStatus.DRAFT,
      endDate: null,
      updatedAt: "2026-10-21T10:00:00.000Z",
    },
  ],
};

const loaded = (currentData: ICompanyDashboardResponse | undefined) => ({
  currentData,
  error: undefined,
  isLoading: false,
  isFetching: false,
  refetch: vi.fn(),
});

describe("CompanyDashboardView", () => {
  beforeEach(() => {
    mocks.verifiedAt = new Date("2026-01-01T00:00:00Z");
    mocks.getDashboard.mockReturnValue(loaded(dashboard));
    mocks.getCurrentUser.mockReturnValue({
      data: { firstName: "Ari", lastName: "Admin" },
    });
    mocks.getProgress.mockReset().mockReturnValue({
      currentData: { contracts: [], totalCount: 0, behindAfterBps: 1000 },
      error: undefined,
      refetch: vi.fn(),
    });
  });

  const render = () => renderToStaticMarkup(<CompanyDashboardView />);
  const withData = (overrides: Partial<ICompanyDashboardResponse>) =>
    mocks.getDashboard.mockReturnValue(loaded({ ...dashboard, ...overrides }));

  it("asks an administrator to verify an unverified company email", () => {
    mocks.verifiedAt = null;

    const markup = render();

    expect(markup).toContain("Verify your company email");
    expect(markup).toContain("office@acme.example");
    expect(markup).toContain("Send a new link");
  });

  it("hides the verification notice once the company email is verified", () => {
    expect(render()).not.toContain("Verify your company email");
  });

  it("greets the administrator by first name, under one page heading", () => {
    const markup = render();

    // The greeting first; it gives way to "Overview" (see useGreeting).
    expect(markup).toMatch(
      /<h1[^>]*><span[^>]*>Good (morning|afternoon|evening), Ari<\/span><\/h1>/,
    );
    expect(markup.match(/<h1/g)).toHaveLength(1);
    expect(markup).toContain("Here’s where your contracts stand today.");
  });

  it("heads the page, then each part of it", () => {
    const markup = render();

    expect(headingProblems(markup)).toEqual([]);
    expect(headingOutline(markup).slice(1)).toEqual([
      { level: 2, text: "Portfolio health" },
      { level: 2, text: "Contracts in progress" },
      { level: 2, text: "Contracts ending soon" },
      { level: 2, text: "Recent activity" },
    ]);
  });

  it("shows portfolio health from the API, and no department listing", () => {
    const markup = render();

    expect(markup).toContain(">Portfolio health</h2>");
    for (const [value, label] of [
      ["1", "Active contracts"],
      ["2", "Stalled contracts"],
      ["1", "Non-compliant contractors"],
      ["3", "Payments overdue"],
    ]) {
      expect(markup).toMatch(
        new RegExp(`>${label}(?:<svg.*?</svg></a>)?</p><p[^>]*>${value}</p>`),
      );
    }
    expect(markup).toContain("no recorded change in 14+ days");

    expect(markup).not.toContain("Department workspaces");
    expect(markup).not.toContain("/dashboards/departments");
    expect(markup).not.toContain("Manage HSE staffing");
  });

  it("offers creating a contract and inviting members from the header", () => {
    const header = /<header[\s\S]*?<\/header>/.exec(render())?.[0] ?? "";
    expect(header).toMatch(
      /href="\/dashboards\/team\?dialog=invite"[^>]*>[\s\S]*Invite members<\/a>/,
    );
    expect(header).toMatch(
      /href="\/dashboards\/contracts\/new"[^>]*>[\s\S]*Create contract<\/a>/,
    );
    expect(header).toContain("Refresh");
  });

  it("links only the figure that has a list to open", () => {
    const figures = render().split("</section>")[0].split("<li>").slice(1);
    expect(figures[0]).toContain('href="/dashboards/contracts?status=active"');
    // A card reacts to the pointer only when it opens something.
    expect(
      figures.map((card) => [
        card.includes("<a "),
        card.includes('data-highlight="true"'),
      ]),
    ).toEqual([
      [true, true],
      [false, false],
      [false, false],
      [false, false],
    ]);
  });

  it("keeps the rest of the dashboard when contract progress can't load", () => {
    mocks.getProgress.mockReturnValue({
      currentData: undefined,
      error: { status: 500, data: {} },
      refetch: vi.fn(),
    });
    const markup = render();
    expect(markup).toContain("Unable to load contract progress.");
    expect(markup).toContain(">Portfolio health</h2>");
    expect(markup).toContain(">Recent activity</h2>");
  });

  it("asks for progress only once the company has contracts", () => {
    render();
    expect(mocks.getProgress).toHaveBeenLastCalledWith(
      { companyId: "company-1" },
      { refetchOnMountOrArgChange: true, skip: false },
    );
    withData({ summary: { ...dashboard.summary, totalContractCount: 0 } });
    expect(render()).not.toContain(">Contracts in progress</h2>");
    expect(mocks.getProgress.mock.lastCall?.[1]).toMatchObject({ skip: true });
  });

  it("colours only the risks that exist", () => {
    withData({
      portfolioHealth: {
        ...dashboard.portfolioHealth,
        stalledContractCount: 0,
      },
    });
    const figures = render().split("<section ")[1].split("<li>").slice(1);
    expect(figures.map((card) => card.includes("bg-destructive/10"))).toEqual([
      false, // Active contracts are never a risk.
      false,
      true,
      true,
    ]);
  });

  it("puts no card inside another, and the urgent lists first", () => {
    const markup = render();
    // The four figures, then progress, ending soon and recent activity.
    expect(markup.match(/data-slot="card"/g)).toHaveLength(7);
    const order = [
      ">Portfolio health</h2>",
      ">Contracts in progress</h2>",
      ">Contracts ending soon</h2>",
      ">Recent activity</h2>",
    ].map((heading) => markup.indexOf(heading));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(markup).not.toContain("Quick actions");
    expect(markup).not.toContain("Contract updates");
    // Contract progress is outlined in green.
    expect(markup.match(/ring-success\/25/g)).toHaveLength(1);
  });

  it("lists recent activity and contracts ending soon from real data", () => {
    const markup = render();

    expect(markup).toContain(">Recent activity</h2>");
    expect(markup).toContain("Equipment supply");
    const table =
      /<table[^>]*aria-label="Recent activity"[\s\S]*?<\/table>/.exec(
        markup,
      )?.[0];
    expect(
      [...(table ?? "").matchAll(/<th\b[^>]*>([^<]*)</g)].map(
        ([, text]) => text,
      ),
    ).toEqual(["Contract", "Status", "End date", "Updated"]);
    expect(table).toContain("CTR-002");
    expect(table).toContain(">Draft<");
    expect(table).toContain("Date not available");
    expect(markup).toContain(">Contracts ending soon</h2>");
    expect(markup).toContain("Site services agreement");
    expect(markup).toContain('href="/dashboards/contracts/contract-1"');
    expect(markup).toContain("ending within 30 days");
    // On wide screens activity takes the whole row below the other two.
    expect(markup).toMatch(
      /<div data-slot="card"[^>]*xl:col-span-2[^>]*>(?:(?!data-slot="card")[\s\S])*?>Recent activity<\/h2>|xl:col-span-2[\s\S]{0,600}Recent activity<\/h2>/,
    );
  });

  it("welcomes a first-time owner with a no-contracts state", () => {
    withData({
      summary: {
        ...dashboard.summary,
        totalContractCount: 0,
        activeContractCount: 0,
        expiringContractCount: 0,
      },
      expiringContracts: [],
      recentlyUpdatedContracts: [],
    });

    const markup = render();

    expect(markup).toContain("Welcome to your ContractFlow workspace.");
    expect(markup).toContain(">No contracts yet</h2>");
    expect(markup).toContain(">Invite your team</a>");
    expect(markup).not.toContain(">Contracts ending soon</h2>");
    expect(markup).not.toContain(">Recent activity</h2>");
    expect(headingProblems(markup)).toEqual([]);
    // The getting-started card offers both actions, so the header doesn't.
    expect(markup.match(/href="\/dashboards\/contracts\/new"/g)).toHaveLength(
      1,
    );
    expect(markup.match(/dialog=invite"/g)).toHaveLength(1);
    // The getting-started card alone takes the full width.
    expect(markup).not.toContain("xl:grid-cols-[2fr_1fr]");
  });

  it("shows explicit empty states instead of invented contract rows", () => {
    withData({
      summary: {
        ...dashboard.summary,
        activeContractCount: 0,
        expiringContractCount: 0,
      },
      expiringContracts: [],
      recentlyUpdatedContracts: [],
    });

    const markup = render();

    expect(markup).toContain("There are no active contracts for this company.");
    expect(markup).toContain(
      "No contracts have been updated in the last 30 days.",
    );
    expect(markup).not.toContain("CTR-001");
  });

  it("shows loading and failed-request states without contract content", () => {
    mocks.getDashboard.mockReturnValue({
      currentData: undefined,
      error: undefined,
      isLoading: true,
      isFetching: true,
      refetch: vi.fn(),
    });
    const loadingMarkup = render();
    expect(loadingMarkup).toContain("Loading company dashboard");
    expect(loadingMarkup).not.toContain("Site services agreement");

    mocks.getDashboard.mockReturnValue({
      currentData: undefined,
      error: { status: 500, data: { message: "Unavailable" } },
      isLoading: false,
      isFetching: false,
      refetch: vi.fn(),
    });
    const errorMarkup = render();
    expect(errorMarkup).toContain("Dashboard data could not be loaded");
    expect(errorMarkup).toContain("Retry");
    expect(errorMarkup).not.toContain("Site services agreement");
  });

  it("uses the configured expiry window for the ending-soon copy", () => {
    withData({
      expiryWindowDays: 45,
      summary: { ...dashboard.summary, activeContractCount: 2 },
      expiringContracts: [],
      recentlyUpdatedContracts: [],
    });

    const markup = render();

    expect(markup).toContain("ending within 45 days");
    expect(markup).toContain(
      "No active contracts end within the next 45 days.",
    );
  });
});

describe("greetingFor", () => {
  it("follows the time of day in the user's time zone", () => {
    expect(greetingFor("UTC", new Date("2026-11-09T09:30:00Z"))).toBe(
      "Good morning",
    );
    // Lagos is UTC+1: 13:00 UTC is 14:00 there, and 17:30 UTC is 18:30.
    expect(greetingFor("Africa/Lagos", new Date("2026-11-09T13:00:00Z"))).toBe(
      "Good afternoon",
    );
    expect(greetingFor("Africa/Lagos", new Date("2026-11-09T17:30:00Z"))).toBe(
      "Good evening",
    );
  });
});
