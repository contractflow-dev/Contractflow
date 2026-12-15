// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DataTable, type DataTableColumn } from "./data-table";

// jsdom has no PointerEvent, which the checkbox dispatches when pressed.
window.PointerEvent ??= MouseEvent as unknown as typeof PointerEvent;

afterEach(cleanup);

interface Row {
  id: string;
  name: string;
}

const rows: Row[] = [
  { id: "a", name: "Alpha" },
  { id: "b", name: "Bravo" },
  { id: "c", name: "Charlie" },
];
const columns: ReadonlyArray<DataTableColumn<Row>> = [
  { id: "name", header: "Name", cell: (row) => row.name },
];

function Harness({
  locked = [],
  onChange,
  withCards = false,
}: {
  locked?: string[];
  onChange?: (selected: Set<string>) => void;
  withCards?: boolean;
}) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  return (
    <DataTable
      label="Things"
      columns={columns}
      rows={rows}
      getRowKey={(row) => row.id}
      loadingLabel="Loading…"
      empty={null}
      renderCard={withCards ? (row) => <span>{row.name}</span> : undefined}
      selection={{
        selected,
        onChange: (next) => {
          setSelected(next);
          onChange?.(next);
        },
        rowLabel: (row) => `Select ${row.name}`,
        isLocked: (row) => locked.includes(row.id),
      }}
    />
  );
}

const box = (name: string) => screen.getByRole("checkbox", { name });

describe("DataTable selection", () => {
  it("ticks rows one at a time, each with its own label", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup({ delay: null });
    render(<Harness onChange={onChange} />);

    await user.click(box("Select Bravo"));
    expect(onChange).toHaveBeenLastCalledWith(new Set(["b"]));
    expect(box("Select Bravo").getAttribute("aria-checked")).toBe("true");
    // The page box shows a partial selection.
    expect(
      box("Select every row on this page").getAttribute("aria-checked"),
    ).toBe("mixed");

    await user.click(box("Select Bravo"));
    expect(onChange).toHaveBeenLastCalledWith(new Set());
  });

  it("selects and clears every row on the page", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup({ delay: null });
    render(<Harness onChange={onChange} />);

    await user.click(box("Select every row on this page"));
    expect(onChange).toHaveBeenLastCalledWith(new Set(["a", "b", "c"]));
    expect(
      box("Select every row on this page").getAttribute("aria-checked"),
    ).toBe("true");

    await user.click(box("Select every row on this page"));
    expect(onChange).toHaveBeenLastCalledWith(new Set());
  });

  it("shows locked rows ticked, and never selects them", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup({ delay: null });
    render(<Harness locked={["a"]} onChange={onChange} />);

    const lockedBox = box("Select Alpha");
    expect(lockedBox.getAttribute("aria-checked")).toBe("true");
    expect(lockedBox.getAttribute("aria-disabled")).toBe("true");

    await user.click(box("Select every row on this page"));
    expect(onChange).toHaveBeenLastCalledWith(new Set(["b", "c"]));
  });

  it("ticks a whole range with shift, skipping locked rows", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup({ delay: null });
    render(<Harness locked={["b"]} onChange={onChange} />);

    await user.click(box("Select Alpha"));
    await user.keyboard("{Shift>}");
    await user.click(box("Select Charlie"));
    await user.keyboard("{/Shift}");
    // Alpha to Charlie; Bravo is locked, so it is never part of it.
    expect(onChange).toHaveBeenLastCalledWith(new Set(["a", "c"]));

    // Shift again unticks the range from the last row pressed.
    await user.keyboard("{Shift>}");
    await user.click(box("Select Alpha"));
    await user.keyboard("{/Shift}");
    expect(onChange).toHaveBeenLastCalledWith(new Set());
  });

  it("ticks a row from anywhere in its 44px target, once", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup({ delay: null });
    render(<Harness onChange={onChange} />);

    const target = box("Select Bravo").closest("label")!;
    expect(target.className).toContain("size-11");
    await user.click(target);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(new Set(["b"]));
  });

  it("puts a checkbox on each phone card too", () => {
    render(<Harness withCards />);
    const cards = screen.getByRole("list", { name: "Things" });
    expect(within(cards).getAllByRole("checkbox")).toHaveLength(3);
  });

  it("adds no checkboxes without a selection", () => {
    render(
      <DataTable
        label="Things"
        columns={columns}
        rows={rows}
        getRowKey={(row) => row.id}
        loadingLabel="Loading…"
        empty={null}
      />,
    );
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});
