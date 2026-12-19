// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatCalendarDate } from "@/lib/format";
import { DatePicker, DateTimePicker } from "./date-picker";
import { FormField } from "./form-field";
import { pickDate } from "./pick-date.test-helper";

afterEach(cleanup);

// Opening a calendar is slow when the whole suite runs at once.
vi.setConfig({ testTimeout: 15_000 });

function DateHarness({
  initial = "",
  onChange = () => {},
  required,
  ...props
}: {
  initial?: string;
  onChange?: (value: string) => void;
  required?: boolean;
  min?: string;
  max?: string;
  readOnly?: boolean;
}) {
  const [value, setValue] = useState(initial);
  return (
    <FormField id="due" label="Due date" required={required}>
      {(control) => (
        <DatePicker
          {...control}
          {...props}
          value={value}
          onValueChange={(next) => {
            setValue(next);
            onChange(next);
          }}
        />
      )}
    </FormField>
  );
}

const day = (value: string) =>
  document.querySelector<HTMLButtonElement>(
    `td[data-day="${value}"]:not([data-outside]) button`,
  );

describe("DatePicker", () => {
  it("gives back the chosen day, closes, and describes the field by it", async () => {
    const onChange = vi.fn();
    render(<DateHarness onChange={onChange} />);
    const trigger = screen.getByLabelText("Due date");
    expect(trigger.textContent).toContain("Pick a date");

    await pickDate(trigger, "2028-02-29");
    expect(onChange.mock.calls).toEqual([["2028-02-29"]]);
    const text = formatCalendarDate("2028-02-29");
    expect(trigger.textContent).toContain(text);
    const ids = trigger.getAttribute("aria-describedby")!.split(" ");
    expect(document.getElementById(ids[0])?.textContent).toBe(text);
  });

  it("opens on the chosen day and can't choose outside min and max", async () => {
    render(
      <DateHarness initial="2026-05-10" min="2026-05-05" max="2026-05-20" />,
    );
    fireEvent.click(screen.getByLabelText("Due date"));
    await waitFor(() => expect(document.activeElement).toBe(day("2026-05-10")));
    expect(day("2026-05-04")?.disabled).toBe(true);
    expect(day("2026-05-05")?.disabled).toBe(false);
    expect(day("2026-05-20")?.disabled).toBe(false);
    expect(day("2026-05-21")?.disabled).toBe(true);
  });

  it("moves between days with the arrow keys", async () => {
    render(<DateHarness initial="2026-05-31" />);
    fireEvent.click(screen.getByLabelText("Due date"));
    await waitFor(() => expect(document.activeElement).toBe(day("2026-05-31")));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    await waitFor(() => expect(document.activeElement).toBe(day("2026-06-07")));
  });

  it("clears an optional date but not a required one", async () => {
    const onChange = vi.fn();
    const { unmount } = render(
      <DateHarness initial="2026-05-10" onChange={onChange} />,
    );
    fireEvent.click(screen.getByLabelText("Due date"));
    fireEvent.click(await screen.findByRole("button", { name: "Clear date" }));
    expect(onChange).toHaveBeenCalledWith("");
    unmount();

    render(<DateHarness initial="2026-05-10" required />);
    fireEvent.click(screen.getByLabelText(/Due date/));
    await waitFor(() => expect(day("2026-05-10")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Clear date" })).toBeNull();
  });

  it("shows a read-only date as text", () => {
    render(<DateHarness initial="2026-05-10" readOnly />);
    const input = screen.getByLabelText("Due date") as HTMLInputElement;
    expect(input.readOnly).toBe(true);
    expect(input.value).toBe(formatCalendarDate("2026-05-10"));
  });
});

describe("DateTimePicker", () => {
  it("has no value until both the date and the time are set", async () => {
    const onChange = vi.fn();
    function Harness() {
      const [value, setValue] = useState("");
      return (
        <FormField id="at" label="When it happened">
          {(control) => (
            <DateTimePicker
              {...control}
              timeLabel="Time of day"
              value={value}
              onValueChange={(next) => {
                setValue(next);
                onChange(next);
              }}
            />
          )}
        </FormField>
      );
    }
    render(<Harness />);
    const date = screen.getByLabelText("When it happened");
    const time = screen.getByLabelText("Time of day") as HTMLInputElement;

    await pickDate(date, "2026-05-10");
    expect(onChange).not.toHaveBeenCalled();
    expect(date.textContent).toContain(formatCalendarDate("2026-05-10"));

    fireEvent.change(time, { target: { value: "14:30" } });
    expect(onChange).toHaveBeenLastCalledWith("2026-05-10T14:30");

    fireEvent.change(time, { target: { value: "" } });
    expect(onChange).toHaveBeenLastCalledWith("");
    expect(date.textContent).toContain(formatCalendarDate("2026-05-10"));
  });
});
