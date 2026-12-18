// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { DataTableSearch } from "./data-table-toolbar";

afterEach(cleanup);

function Harness({ onSubmit }: { onSubmit: (value: string) => void }) {
  const [value, setValue] = useState("");
  return (
    <DataTableSearch
      id="thing-search"
      label="Search things"
      formLabel="Things"
      value={value}
      onChange={setValue}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(value);
      }}
      onClear={() => setValue("")}
    />
  );
}

describe("DataTableSearch", () => {
  it("has no Search button; Enter submits the search", async () => {
    const onSubmit = vi.fn();
    const user = userEvent.setup({ delay: null });
    render(<Harness onSubmit={onSubmit} />);

    expect(screen.queryByRole("button", { name: "Search" })).toBeNull();
    await user.type(screen.getByLabelText("Search things"), "jetty{Enter}");
    expect(onSubmit).toHaveBeenCalledOnce();
    expect(onSubmit).toHaveBeenLastCalledWith("jetty");
  });

  it("empties the box with its ✕, idle when there's nothing to clear", async () => {
    const user = userEvent.setup({ delay: null });
    render(<Harness onSubmit={vi.fn()} />);
    const clear = screen.getByRole("button", { name: "Clear search" });
    expect(clear.hasAttribute("disabled")).toBe(true);

    await user.type(screen.getByLabelText("Search things"), "jetty");
    expect(clear.hasAttribute("disabled")).toBe(false);
    await user.click(clear);
    expect(
      (screen.getByLabelText("Search things") as HTMLInputElement).value,
    ).toBe("");
    expect(clear.hasAttribute("disabled")).toBe(true);
  });
});
