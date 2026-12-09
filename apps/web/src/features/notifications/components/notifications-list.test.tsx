// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { NotificationItem } from "@contractflow/contracts-schema";
import { NotificationsList } from "./notifications-list";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  count: vi.fn(),
  markRead: vi.fn(),
  markAllRead: vi.fn(),
}));

vi.mock("@/services/notificationsApi", () => ({
  useGetNotificationsQuery: mocks.list,
  useGetUnreadNotificationCountQuery: mocks.count,
  useMarkNotificationReadMutation: () => [mocks.markRead, {}],
  useMarkAllNotificationsReadMutation: () => [mocks.markAllRead, {}],
}));
vi.mock("@/hooks/use-user-time-zone", () => ({ useUserTimeZone: () => "UTC" }));
vi.mock("next/link", () => ({
  // A plain link that doesn't navigate (jsdom can't).
  default: ({
    href,
    children,
    onClick,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
    onClick?: (event: React.MouseEvent) => void;
  } & Record<string, unknown>) => (
    <a
      href={href}
      {...props}
      onClick={(event) => {
        onClick?.(event);
        event.preventDefault();
      }}
    >
      {children}
    </a>
  ),
}));

afterEach(cleanup);

const item = (
  id: string,
  overrides: Partial<NotificationItem> = {},
): NotificationItem => ({
  id,
  contractId: "contract-7",
  action: "milestone.submitted",
  workspace: "project",
  entityType: "milestone",
  entityId: `milestone-${id}`,
  title: `CTR-007: Milestone ${id} is waiting for your approval`,
  body: "Submitted milestone Foundations for approval.",
  createdAt: new Date().toISOString(),
  readAt: null,
  ...overrides,
});

const page = (data: NotificationItem[]) => ({
  currentData: {
    data,
    meta: {
      totalItems: data.length,
      itemCount: data.length,
      itemsPerPage: 20,
      totalPages: 1,
      currentPage: 1,
    },
  },
  error: undefined,
  isLoading: false,
  isFetching: false,
  refetch: vi.fn(),
});

describe("NotificationsList", () => {
  beforeEach(() => {
    mocks.list.mockReset().mockReturnValue(page([item("1"), item("2")]));
    mocks.count.mockReset().mockReturnValue({ currentData: { count: 2 } });
    mocks.markRead.mockReset();
    mocks.markAllRead.mockReset();
  });

  it("shows unread notifications first, each linked to its record", () => {
    render(<NotificationsList companyId="company-1" />);

    expect(mocks.list).toHaveBeenLastCalledWith({
      companyId: "company-1",
      page: 1,
      limit: 20,
      unread: true,
    });
    const list = screen.getByRole("list", { name: "Notifications" });
    const links = within(list).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/dashboards/contracts/contract-7/workspaces/project/milestones/milestone-1",
      "/dashboards/contracts/contract-7/workspaces/project/milestones/milestone-2",
    ]);
    expect(links[0].textContent).toContain("Unread: CTR-007: Milestone 1");
    expect(screen.getByText("2 unread notifications.")).toBeTruthy();
  });

  it("marks one read from its button or by opening it, and all from the header", async () => {
    const user = userEvent.setup({ delay: null });
    render(<NotificationsList companyId="company-1" />);

    await user.click(
      screen.getByRole("button", {
        name: "Mark as read: CTR-007: Milestone 1 is waiting for your approval",
      }),
    );
    expect(mocks.markRead).toHaveBeenCalledWith({
      companyId: "company-1",
      notificationId: "1",
    });

    await user.click(screen.getAllByRole("link")[1]);
    expect(mocks.markRead).toHaveBeenLastCalledWith({
      companyId: "company-1",
      notificationId: "2",
    });

    await user.click(screen.getByRole("button", { name: "Mark all as read" }));
    expect(mocks.markAllRead).toHaveBeenCalledWith({ companyId: "company-1" });
  });

  it("switches to all notifications, without a mark-read button on read ones", async () => {
    mocks.list.mockImplementation(({ unread }: { unread: boolean }) =>
      unread
        ? page([item("1")])
        : page([item("1"), item("3", { readAt: "2026-12-01T10:00:00.000Z" })]),
    );
    const user = userEvent.setup({ delay: null });
    render(<NotificationsList companyId="company-1" />);

    await user.click(screen.getByRole("button", { name: "All" }));

    expect(
      screen.getByRole("button", { name: "All" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(mocks.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ unread: false, page: 1 }),
    );
    expect(
      screen.getAllByRole("button", { name: /^Mark as read/ }),
    ).toHaveLength(1);
  });

  it("says when there is nothing unread, without offering to mark all read", () => {
    mocks.list.mockReturnValue(page([]));
    mocks.count.mockReturnValue({ currentData: { count: 0 } });
    render(<NotificationsList companyId="company-1" />);

    expect(screen.getByText("You're all caught up")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Mark all as read" }),
    ).toBeNull();
  });

  it("shows a load error with Retry", async () => {
    const refetch = vi.fn();
    mocks.list.mockReturnValue({
      currentData: undefined,
      error: { status: 500 },
      isLoading: false,
      isFetching: false,
      refetch,
    });
    const user = userEvent.setup({ delay: null });
    render(<NotificationsList companyId="company-1" />);

    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(refetch).toHaveBeenCalled();
  });
});
