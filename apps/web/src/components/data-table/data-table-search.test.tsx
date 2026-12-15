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
  it("searches with its button or Enter, not while typing", async () => {
    const onSubmit = vi.fn();
    const user = userEvent.setup({ delay: null });
    render(<Harness onSubmit={onSubmit} />);

    await user.type(screen.getByLabelText("Search things"), "jetty");
    expect(onSubmit).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Search" }));
    expect(onSubmit).toHaveBeenLastCalledWith("jetty");

    await user.type(screen.getByLabelText("Search things"), " works{Enter}");
    expect(onSubmit).toHaveBeenLastCalledWith("jetty works");
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });
});
