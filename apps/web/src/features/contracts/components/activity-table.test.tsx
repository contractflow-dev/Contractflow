// @vitest-environment jsdom
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { ContractActivityItem } from "@/services/contractApi";
import { ActivityTable } from "./activity-table";

afterEach(cleanup);

function entry(
  overrides: Partial<ContractActivityItem> = {},
): ContractActivityItem {
  return {
    id: "act-1",
    action: "contract.site_created",
    entityType: "contract",
    entityId: "6f1c2a4e-0000-4000-8000-000000000001",
    workspace: null,
    reason: null,
    summary: "Added site SITE-01 to CTR-001.",
    actorUserId: "member-2",
    actorName: "Bola Adeyemi",
    target: null,
    occurredAt: "2026-11-09T14:30:27.000Z",
    ...overrides,
  };
}

function setup(
  entries: ContractActivityItem[],
  link: (entry: ContractActivityItem) => { href: string; text: string } | null,
) {
  render(
    <ActivityTable
      label="Contract activity"
      entries={entries}
      viewer={{ membershipId: "member-self", companyName: "Acme Works" }}
      timeZone="UTC"
      link={link}
    />,
  );
  return {
    user: userEvent.setup({ delay: null }),
    table: within(screen.getByRole("table", { name: "Contract activity" })),
  };
}

describe("ActivityTable", () => {
  it("opens everything about an entry, then returns to its View button", async () => {
    const { user, table } = setup(
      [
        entry({ workspace: "hse", reason: "Agreed on site" }),
        entry({ id: "act-2", action: "document.deleted" }),
      ],
      ({ action }) =>
        action === "contract.site_created"
          ? { href: "/sites", text: "Open Sites" }
          : null,
    );
    const view = table.getByRole("button", { name: /^View: Site added, / });
    await user.click(view);

    const panel = await screen.findByRole("dialog", { name: "Site added" });
    const text = panel.textContent ?? "";
    for (const part of [
      "Added site SITE-01 to CTR-001.",
      "Bola Adeyemi",
      "HSE",
      "Agreed on site",
      // To the second, unlike the table.
      ":27",
    ]) {
      expect(text).toContain(part);
    }
    expect(
      within(panel)
        .getByRole("link", { name: "Open Sites" })
        .getAttribute("href"),
    ).toBe("/sites");
    // The record's id stays out of sight.
    expect(text).not.toContain("6f1c2a4e");

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(view);
  });

  it("offers no link, and no reason, for an entry without them", async () => {
    const { user, table } = setup(
      [entry({ action: "document.deleted", summary: "" })],
      () => null,
    );
    await user.click(table.getByRole("button", { name: /^View: / }));
    const panel = await screen.findByRole("dialog", {
      name: "Document deleted",
    });
    expect(within(panel).queryByRole("link")).toBeNull();
    expect(within(panel).queryByText("Reason")).toBeNull();
    expect(panel.textContent).toContain("No description was recorded.");
    expect(panel.textContent).toContain("Whole contract");
  });
});
