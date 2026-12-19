import { fireEvent, waitFor } from "@testing-library/react";

/** Chooses a `YYYY-MM-DD` day in a `DatePicker`, as a person would. */
export async function pickDate(trigger: HTMLElement, value: string) {
  const [year, month] = value.split("-").map(Number);
  fireEvent.click(trigger);
  const calendar = await waitFor(() => {
    const found = document.querySelector<HTMLElement>(
      '[data-slot="popover-content"] [data-slot="calendar"]',
    );
    // The filters' own popover can be open around it, so look for the calendar.
    if (!found) throw new Error("The calendar didn't open.");
    return found;
  });
  const select = (name: RegExp) =>
    [...calendar.querySelectorAll("select")].find((element) =>
      name.test(element.getAttribute("aria-label") ?? ""),
    )!;
  fireEvent.change(select(/year/i), { target: { value: String(year) } });
  fireEvent.change(select(/month/i), { target: { value: String(month - 1) } });
  const day = calendar.querySelector(
    `td[data-day="${value}"]:not([data-outside]) button`,
  );
  if (!day) throw new Error(`${value} isn't in the calendar.`);
  fireEvent.click(day);
  await waitFor(() => {
    if (document.contains(calendar)) throw new Error("Still open.");
  });
}
