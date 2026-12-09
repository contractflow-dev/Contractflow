// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DataList, ListFrame, ListItem } from "./data-list";

afterEach(cleanup);

const items = [
  { id: "a", name: "Alpha" },
  { id: "b", name: "Bravo" },
];

function renderList(props: Partial<Parameters<typeof DataList>[0]> = {}) {
  return render(
    <DataList
      label="Things"
      items={items}
      getItemKey={(item) => (item as (typeof items)[number]).id}
      renderItem={(item) => (
        <ListItem title={(item as (typeof items)[number]).name} />
      )}
      loadingLabel="Loading things…"
      empty={<p>Nothing yet</p>}
      {...props}
    />,
  );
}

describe("DataList", () => {
  it("shows the rows in a named list", () => {
    renderList();
    const list = screen.getByRole("list", { name: "Things" });
    expect(list.tagName).toBe("UL");
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["Alpha", "Bravo"]);
  });

  it("uses an ordered list when the order means something", () => {
    renderList({ ordered: true });
    expect(screen.getByRole("list", { name: "Things" }).tagName).toBe("OL");
  });

  it("shows the error with Retry instead of rows", async () => {
    const onRetry = vi.fn();
    const user = userEvent.setup({ delay: null });
    renderList({ error: "Unable to load things.", onRetry, isLoading: true });

    expect(screen.getByText("Unable to load things.")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Things" })).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("announces the first load with a skeleton", () => {
    renderList({ isLoading: true });
    expect(
      screen.getByRole("status", { name: "Loading things…" }),
    ).toBeTruthy();
    expect(screen.queryByText("Alpha")).toBeNull();
  });

  it("shows the empty state without items", () => {
    renderList({ items: [] });
    expect(screen.getByText("Nothing yet")).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
  });
});

describe("ListItem", () => {
  it("lays out the icon, text lines, extra content and actions", () => {
    render(
      <ListFrame label="Files">
        <ListItem
          id="file-1"
          icon={<svg data-testid="icon" aria-hidden="true" />}
          title="Site plan"
          description="plan.pdf · version 2"
          meta="Uploaded 1 Dec"
          actions={<button type="button">Download</button>}
        >
          <a href="/x">Open</a>
        </ListItem>
      </ListFrame>,
    );

    const item = within(screen.getByRole("list", { name: "Files" })).getByRole(
      "listitem",
    );
    expect(item.id).toBe("file-1");
    expect(within(item).getByTestId("icon")).toBeTruthy();
    expect(within(item).getByText("Site plan")).toBeTruthy();
    expect(within(item).getByText("plan.pdf · version 2")).toBeTruthy();
    expect(within(item).getByText("Uploaded 1 Dec")).toBeTruthy();
    expect(within(item).getByRole("link", { name: "Open" })).toBeTruthy();
    expect(within(item).getByRole("button", { name: "Download" })).toBeTruthy();
  });

  it("leaves out the lines it is not given", () => {
    render(
      <ListFrame>
        <ListItem title="Only a title" />
      </ListFrame>,
    );
    expect(screen.getByRole("listitem").querySelectorAll("p")).toHaveLength(1);
  });
});
