// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { WorkflowNotification } from "@contractflow/contracts-schema";
import { loaded, mutation, page } from "../contracts/project/project-fixtures";
import { NotificationsList } from "./notifications-list";

vi.setConfig({ testTimeout: 20_000 });

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  count: vi.fn(),
  markRead: vi.fn(),
  markAllRead: vi.fn(),
}));

vi.mock("@/services/notificationsApi", () => ({
  useGetNotificationsQuery: mocks.list,
  useGetNotificationUnreadCountQuery: mocks.count,
  useMarkNotificationReadMutation: () => mutation(mocks.markRead),
  useMarkAllNotificationsReadMutation: () => mutation(mocks.markAllRead),
}));
vi.mock("@/hooks/use-user-time-zone", () => ({
  useUserTimeZone: () => "UTC",
}));

const notification = (
  overrides: Partial<WorkflowNotification> = {},
): WorkflowNotification => ({
  id: "n-1",
  contractId: "c-1",
  contractReference: "CTR-001",
  action: "invoice.submitted",
  title: "Invoice submitted for certification",
  body: "CTR-001 · Submitted invoice INV-7.",
  needsAction: true,
  subject: { type: "invoice", id: "i-1" },
  readAt: null,
  createdAt: "2026-12-08T09:00:00.000Z",
  ...overrides,
});

describe("NotificationsList", () => {
  beforeEach(() => {
    mocks.list.mockReset().mockReturnValue(
      loaded(
        page([
          notification(),
          notification({
            id: "n-2",
            action: "milestone.approved",
            title: "Your milestone submission was approved",
            needsAction: false,
            subject: { type: "milestone", id: "m-1" },
            readAt: "2026-12-08T10:00:00.000Z",
          }),
        ]),
      ),
    );
    mocks.count
      .mockReset()
      .mockReturnValue(loaded({ unread: 1, needsAction: 1 }));
    mocks.markRead.mockReset();
    mocks.markAllRead.mockReset();
  });
  afterEach(cleanup);

  it("lists the member’s notifications, linked to each record", () => {
    render(<NotificationsList companyId="company-1" />);
    const table = screen.getByRole("table", { name: "Notifications" });

    expect(
      within(table)
        .getByRole("link", { name: "Invoice submitted for certification" })
        .getAttribute("href"),
    ).toBe("/dashboards/contracts/c-1/workspaces/finance/invoices/i-1");
    expect(within(table).getByText("Needs action")).toBeTruthy();
    expect(within(table).getByText("Read")).toBeTruthy();
    expect(screen.getByText(/^1 unread\./)).toBeTruthy();
  });

  it("marks a notification read when it is opened, and not again", async () => {
    render(<NotificationsList companyId="company-1" />);
    const table = screen.getByRole("table", { name: "Notifications" });
    const user = userEvent.setup();

    await user.click(
      within(table).getByRole("link", {
        name: "Invoice submitted for certification",
      }),
    );
    expect(mocks.markRead).toHaveBeenCalledWith({
      companyId: "company-1",
      notificationId: "n-1",
    });

    mocks.markRead.mockClear();
    await user.click(
      within(table).getByRole("link", {
        name: "Your milestone submission was approved",
      }),
    );
    expect(mocks.markRead).not.toHaveBeenCalled();
  });

  it("marks everything read", async () => {
    render(<NotificationsList companyId="company-1" />);
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Mark all as read" }));
    expect(mocks.markAllRead).toHaveBeenCalledWith({ companyId: "company-1" });
  });

  it("offers to show everything when nothing is unread", () => {
    mocks.list.mockReturnValue(loaded(page([])));
    mocks.count.mockReturnValue(loaded({ unread: 0, needsAction: 0 }));
    render(<NotificationsList companyId="company-1" />);

    expect(screen.getByText("No notifications yet")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Mark all as read" }),
    ).toBeNull();
  });
});
