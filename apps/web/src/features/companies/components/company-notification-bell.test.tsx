import { renderToStaticMarkup } from "react-dom/server";
import {
  cloneElement,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
} from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ECompanyRole,
  ECompanyStatus,
  ECompanyUserStatus,
  ECountryCode,
  ECurrencyCode,
  EContractStatus,
  EPartyType,
} from "@contractflow/contracts-schema";
import type {
  ICompanyAccessResponse,
  ICompanyDashboardContract,
  IncomingContractInvitation,
} from "@contractflow/contracts-schema";
import type { NotificationItem } from "@contractflow/contracts-schema";
import {
  bellLabel,
  buildCompanyNotifications,
  CompanyNotificationBell,
} from "./company-notification-bell";

const mocks = vi.hoisted(() => ({
  invitations: vi.fn(),
  dashboard: vi.fn(),
  notifications: vi.fn(),
  unreadCount: vi.fn(),
  markRead: vi.fn(),
  markAllRead: vi.fn(),
}));

vi.mock("@/services/notificationsApi", () => ({
  notificationsApi: { util: { invalidateTags: vi.fn() } },
  useGetNotificationsQuery: mocks.notifications,
  useGetUnreadNotificationCountQuery: mocks.unreadCount,
  useMarkNotificationReadMutation: () => [mocks.markRead, {}],
  useMarkAllNotificationsReadMutation: () => [mocks.markAllRead, {}],
}));
vi.mock("@/store/hooks", () => ({ useAppDispatch: () => vi.fn() }));

vi.mock("@/services/contractApi", () => ({
  useGetIncomingContractInvitationsQuery: mocks.invitations,
}));
vi.mock("@/services/companiesApi", () => ({
  useGetCompanyDashboardQuery: mocks.dashboard,
}));
vi.mock("@/hooks/use-user-time-zone", () => ({
  useUserTimeZone: () => "UTC",
}));

// The real menu renders its items in a portal only while open; render them
// inline so the content can be checked.
vi.mock("@workspace/ui/components/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuContent: ({ children }: { children: ReactNode }) => (
    <div role="menu">{children}</div>
  ),
  DropdownMenuGroup: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuLabel: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuSeparator: () => <hr />,
  DropdownMenuTrigger: ({ children, ...props }: ComponentProps<"button">) => (
    <button {...props}>{children}</button>
  ),
  DropdownMenuLinkItem: ({
    render,
    children,
  }: {
    render: ReactElement<{ role?: string }>;
    children: ReactNode;
  }) => cloneElement(render, { role: "menuitem" }, children),
}));

const invitation: IncomingContractInvitation = {
  id: "inv-1",
  contractTitle: "Pipeline inspection",
  contractReference: "CTR-009",
  invitingCompanyName: "Delta Energy",
  partyType: EPartyType.AWARDED,
  email: "office@acme.example",
  createdAt: "2026-11-01T00:00:00.000Z",
  expiresAt: "2026-11-20T00:00:00.000Z",
};

const expiring: ICompanyDashboardContract = {
  id: "contract-1",
  referenceNumber: "CTR-001",
  title: "Site services agreement",
  status: EContractStatus.ACTIVE,
  endDate: "2026-11-15",
  updatedAt: "2026-11-01T00:00:00.000Z",
};

function accessFor(
  canManageCompany: boolean,
  verifiedAt: Date | null = new Date("2026-01-01T00:00:00Z"),
): ICompanyAccessResponse {
  return {
    company: {
      id: "company-1",
      name: "Acme Works",
      legalName: "Acme Works Limited",
      registrationNumber: "",
      taxIdentificationNumber: "",
      email: "office@acme.example",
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
      verifiedAt,
    },
    membership: {
      id: "membership-1",
      companyId: "company-1",
      companyRole: canManageCompany
        ? ECompanyRole.COMPANY_ADMIN
        : ECompanyRole.MEMBER,
      status: ECompanyUserStatus.ACTIVE,
      canManageCompany,
    },
  };
}

describe("buildCompanyNotifications", () => {
  const now = new Date("2026-11-10T12:00:00Z");

  it("lists invitations, then email verification, then contracts ending soon", () => {
    const items = buildCompanyNotifications({
      company: { email: "office@acme.example", verifiedAt: null },
      invitations: [invitation],
      expiringContracts: [expiring],
      timeZone: "UTC",
      now,
    });

    expect(items.map((item) => item.kind)).toEqual([
      "invitation",
      "verification",
      "expiring",
    ]);
    expect(items[0]).toMatchObject({
      title: "Delta Energy invited you to CTR-009",
      href: "/dashboards#contract-invitations",
    });
    expect(items[0].detail).toContain("Pipeline inspection");
    expect(items[0].detail).toMatch(/expires .*2026/);
    expect(items[1]).toMatchObject({
      title: "Verify your company email",
      href: "/dashboards/profile",
    });
    expect(items[1].detail).toContain("office@acme.example");
    expect(items[2]).toMatchObject({
      title: "CTR-001 ends in 5 days",
      detail: "Site services agreement",
      href: "/dashboards/contracts/contract-1",
    });
  });

  it("is empty when nothing needs attention", () => {
    expect(
      buildCompanyNotifications({
        company: { email: "office@acme.example", verifiedAt: new Date() },
        invitations: [],
        expiringContracts: [],
        now,
      }),
    ).toEqual([]);
  });

  it("words contracts ending today and tomorrow plainly", () => {
    const titles = buildCompanyNotifications({
      company: { email: "office@acme.example", verifiedAt: new Date() },
      invitations: [],
      expiringContracts: [
        { ...expiring, id: "a", endDate: "2026-11-10" },
        { ...expiring, id: "b", endDate: "2026-11-11" },
      ],
      now,
    }).map((item) => item.title);

    expect(titles).toEqual(["CTR-001 ends today", "CTR-001 ends tomorrow"]);
  });
});

const notification = (
  id: string,
  overrides: Partial<NotificationItem> = {},
): NotificationItem => ({
  id,
  contractId: "contract-7",
  action: "milestone.submitted",
  workspace: "project",
  entityType: "milestone",
  entityId: "milestone-3",
  title: "CTR-007: A milestone is waiting for your approval",
  body: "Submitted milestone Foundations for approval.",
  createdAt: "2026-11-10T09:00:00.000Z",
  readAt: null,
  ...overrides,
});

describe("bellLabel", () => {
  it("says what is waiting, in words", () => {
    expect(bellLabel(0, 0)).toBe("Notifications");
    expect(bellLabel(2, 0)).toBe("Notifications, 2 unread");
    expect(bellLabel(0, 1)).toBe("Notifications, 1 reminder");
    expect(bellLabel(3, 2)).toBe("Notifications, 3 unread, 2 reminders");
  });
});

describe("CompanyNotificationBell", () => {
  beforeEach(() => {
    mocks.invitations.mockReset().mockReturnValue({
      currentData: [invitation],
      error: undefined,
    });
    mocks.dashboard.mockReset().mockReturnValue({
      currentData: { expiringContracts: [expiring] },
      error: undefined,
    });
    mocks.notifications.mockReset().mockReturnValue({
      currentData: {
        data: [
          notification("n-1"),
          notification("n-2", {
            action: "variation.approved",
            entityType: "contract_variation",
            entityId: "variation-4",
            title: "CTR-007: A variation was approved",
            readAt: "2026-11-10T10:00:00.000Z",
          }),
        ],
        meta: {},
      },
      error: undefined,
      isLoading: false,
    });
    mocks.unreadCount.mockReset().mockReturnValue({
      currentData: { count: 4 },
    });
  });

  it("counts unread notifications and reminders on the bell", () => {
    const markup = renderToStaticMarkup(
      <CompanyNotificationBell access={accessFor(true, null)} />,
    );

    // 4 unread, plus an invitation, verification and a contract ending.
    expect(markup).toContain(
      'aria-label="Notifications, 4 unread, 3 reminders"',
    );
    expect(markup).toMatch(/aria-hidden="true"[^>]*>7<\/span>/);
  });

  it("previews the newest notifications, linked to their records, unread ones marked", () => {
    const markup = renderToStaticMarkup(
      <CompanyNotificationBell access={accessFor(true)} />,
    );

    expect(mocks.notifications).toHaveBeenCalledWith({
      companyId: "company-1",
      page: 1,
      limit: 5,
    });
    expect(mocks.unreadCount).toHaveBeenCalledWith(
      { companyId: "company-1" },
      expect.objectContaining({
        pollingInterval: 60_000,
        skipPollingIfUnfocused: true,
      }),
    );
    expect(markup).toContain(
      'href="/dashboards/contracts/contract-7/workspaces/project/milestones/milestone-3"',
    );
    expect(markup).toContain(
      'href="/dashboards/contracts/contract-7/workspaces/project/variations/variation-4"',
    );
    expect(markup).toContain("Unread: </span>CTR-007: A milestone is waiting");
    expect(markup).not.toContain("Unread: </span>CTR-007: A variation");
    expect(markup).toContain("Mark all as read");
    expect(markup).toContain('href="/dashboards/notifications"');
  });

  it("keeps the reminders, under their own heading", () => {
    const markup = renderToStaticMarkup(
      <CompanyNotificationBell access={accessFor(true, null)} />,
    );

    expect(markup).toContain("Reminders");
    expect(markup).toMatch(
      /<a[^>]*href="\/dashboards#contract-invitations"[^>]*role="menuitem"|role="menuitem"[^>]*href="\/dashboards#contract-invitations"/,
    );
    expect(markup).toContain('href="/dashboards/profile"');
    expect(markup).toContain('href="/dashboards/contracts/contract-1"');
  });

  it("gives members their notifications, and asks for admin-only reminders only for administrators", () => {
    const markup = renderToStaticMarkup(
      <CompanyNotificationBell access={accessFor(false, null)} />,
    );

    expect(mocks.invitations).toHaveBeenCalledWith(
      { companyId: "company-1" },
      expect.objectContaining({ skip: true }),
    );
    expect(mocks.dashboard).toHaveBeenCalledWith(
      { companyId: "company-1" },
      expect.objectContaining({ skip: true }),
    );
    expect(markup).toContain('aria-label="Notifications, 4 unread"');
    expect(markup).toContain("A milestone is waiting");
    expect(markup).not.toContain("Reminders");
  });

  it("says when everything is dealt with", () => {
    mocks.notifications.mockReturnValue({
      currentData: { data: [], meta: {} },
      error: undefined,
      isLoading: false,
    });
    mocks.unreadCount.mockReturnValue({ currentData: { count: 0 } });

    const markup = renderToStaticMarkup(
      <CompanyNotificationBell access={accessFor(false)} />,
    );

    expect(markup).toContain('aria-label="Notifications"');
    expect(markup).toContain("You&#x27;re all caught up.");
    expect(markup).not.toContain("Mark all as read");
  });

  it("says when notifications or reminders could not be loaded instead of claiming none", () => {
    mocks.notifications.mockReturnValue({
      currentData: undefined,
      error: { status: 500 },
      isLoading: false,
    });
    mocks.invitations.mockReturnValue({
      currentData: undefined,
      error: { status: 500 },
    });
    mocks.dashboard.mockReturnValue({
      currentData: undefined,
      error: undefined,
    });

    const markup = renderToStaticMarkup(
      <CompanyNotificationBell access={accessFor(true)} />,
    );

    expect(markup).toContain("Notifications could not be loaded.");
    expect(markup).toContain("Some reminders could not be loaded.");
    expect(markup).not.toContain("all caught up");
  });
});
