import { describe, expect, it, vi } from "vitest";
import { assignInBatches, type BatchContract } from "./assign-in-batches";

const contracts: BatchContract[] = ["A", "B", "C", "D", "E", "F"].map(
  (ref) => ({ id: ref.toLowerCase(), referenceNumber: ref, title: ref }),
);

describe("assignInBatches", () => {
  it("adds each contract once, never more than the limit at a time", async () => {
    let running = 0;
    let peak = 0;
    const assignOne = vi.fn(async () => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running -= 1;
    });
    const progress: number[] = [];

    const result = await assignInBatches(contracts, assignOne, {
      concurrency: 2,
      describeError: String,
      onProgress: (done) => progress.push(done),
    });

    expect(assignOne).toHaveBeenCalledTimes(6);
    expect(peak).toBe(2);
    expect(progress).toEqual([1, 2, 3, 4, 5, 6]);
    expect(result.succeeded.map(({ id }) => id)).toEqual([
      "a",
      "b",
      "c",
      "d",
      "e",
      "f",
    ]);
    expect(result.failed).toEqual([]);
  });

  it("carries on past failures and reports each, in the order chosen", async () => {
    const result = await assignInBatches(
      contracts,
      async (contract) => {
        if (contract.id === "b" || contract.id === "e") {
          throw new Error(`no ${contract.referenceNumber}`);
        }
      },
      { describeError: (error) => (error as Error).message },
    );

    expect(result.succeeded.map(({ id }) => id)).toEqual(["a", "c", "d", "f"]);
    expect(result.failed).toEqual([
      { contract: contracts[1], message: "no B" },
      { contract: contracts[4], message: "no E" },
    ]);
  });

  it("does nothing for an empty selection", async () => {
    const assignOne = vi.fn();
    await expect(
      assignInBatches([], assignOne, { describeError: String }),
    ).resolves.toEqual({ succeeded: [], failed: [] });
    expect(assignOne).not.toHaveBeenCalled();
  });
});
