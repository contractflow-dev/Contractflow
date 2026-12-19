// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  CompanyContractProgress,
  CompanyContractProgressItem,
} from "@/services/deliveryApi";
import { ContractsInProgress } from "./contracts-in-progress";

afterEach(cleanup);

const item = (
  overrides: Partial<CompanyContractProgressItem> = {},
): CompanyContractProgressItem => ({
  id: "c1",
  referenceNumber: "CTR-001",
  title: "Jetty repairs",
  endDate: "2027-02-01",
  progressBps: 3899,
  expectedBps: 6250,
  stageCount: 5,
  completedStageCount: 2,
  isBehind: true,
  ...overrides,
});

function show(
  contracts: CompanyContractProgressItem[],
  totalCount = contracts.length,
) {
  const data: CompanyContractProgress = {
    contracts,
    totalCount,
    behindAfterBps: 1000,
  };
  render(
    <ContractsInProgress data={data} error={undefined} onRetry={vi.fn()} />,
  );
  return screen.queryAllByRole("listitem");
}

describe("ContractsInProgress", () => {
  it("shows the work done as one bar, what was expected by today, and which is behind", () => {
    const [late, good] = show([
      item(),
      item({
        id: "c2",
        title: "Pipeline",
        progressBps: 7100,
        expectedBps: 7000,
        isBehind: false,
      }),
    ]);
    const bar = within(late).getByRole("progressbar", {
      name: "Work done",
    });
    // Rounded down, so 38.99% never reads as 39%.
    expect(bar.getAttribute("aria-valuenow")).toBe("38");
    expect(bar.getAttribute("aria-valuetext")).toBe("38%");
    expect(within(late).getAllByRole("progressbar")).toHaveLength(1);
    expect(late.textContent).toContain(
      "2 of 5 stages completed · Expected by today: 62%",
    );
    expect(within(late).getByText("Behind")).toBeTruthy();
    expect(within(good).getByText("On track")).toBeTruthy();
    expect(
      within(late)
        .getByRole("link", { name: "Jetty repairs" })
        .getAttribute("href"),
    ).toBe("/dashboards/contracts/c1");
  });

  it("says a contract has no stages instead of showing it at 0%", () => {
    const [row, unweighted] = show([
      item({
        progressBps: null,
        expectedBps: null,
        stageCount: 0,
        completedStageCount: 0,
        isBehind: false,
      }),
      item({ id: "c2", progressBps: null, expectedBps: null, isBehind: false }),
    ]);
    expect(unweighted.textContent).toContain(
      "Its stages have no share of the contract set yet",
    );
    expect(within(row).getByText("No stages planned yet")).toBeTruthy();
    expect(within(row).queryByRole("progressbar")).toBeNull();
    expect(row.textContent).not.toContain("On track");
  });

  it("says when there are more contracts than it shows, and when there are none", () => {
    show([item()], 3);
    expect(screen.getByText(/Showing 1 of 3 active contracts/)).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "View all contracts" })
        .getAttribute("href"),
    ).toBe("/dashboards/contracts");
    cleanup();
    show([]);
    expect(screen.getByText(/There are no active contracts yet/)).toBeTruthy();
  });

  it("loads and fails on its own, with a retry", () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <ContractsInProgress
        data={undefined}
        error={undefined}
        onRetry={onRetry}
      />,
    );
    expect(
      screen.getByRole("status", { name: "Loading contract progress" }),
    ).toBeTruthy();
    rerender(
      <ContractsInProgress
        data={undefined}
        error={{ status: 500, data: {} }}
        onRetry={onRetry}
      />,
    );
    expect(
      screen.getByText(/^Unable to load contract progress\./),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
