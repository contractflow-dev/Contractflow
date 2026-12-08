/** A contract to add to a group, as the results name it. */
export interface BatchContract {
  id: string;
  referenceNumber: string;
  title: string;
}

export interface BatchFailure {
  contract: BatchContract;
  message: string;
}

export interface BatchResult {
  succeeded: BatchContract[];
  failed: BatchFailure[];
}

/** How many requests run at once. */
export const BATCH_CONCURRENCY = 4;

/**
 * Adds each contract with its own request, a few at a time, and reports
 * which succeeded and why the others failed. One failure never stops the
 * rest: every contract is checked by the API on its own.
 */
export async function assignInBatches(
  contracts: readonly BatchContract[],
  assignOne: (contract: BatchContract) => Promise<unknown>,
  {
    concurrency = BATCH_CONCURRENCY,
    describeError,
    onProgress,
  }: {
    concurrency?: number;
    /** The message shown for a failed contract. */
    describeError: (error: unknown) => string;
    /** Called after each contract with how many are done. */
    onProgress?: (done: number) => void;
  },
): Promise<BatchResult> {
  const outcomes: Array<
    { ok: true } | { ok: false; message: string } | undefined
  > = new Array(contracts.length);
  let next = 0;
  let done = 0;

  async function worker() {
    while (next < contracts.length) {
      const index = next++;
      try {
        await assignOne(contracts[index]);
        outcomes[index] = { ok: true };
      } catch (error) {
        outcomes[index] = { ok: false, message: describeError(error) };
      }
      done += 1;
      onProgress?.(done);
    }
  }

  await Promise.all(
    Array.from(
      { length: Math.max(1, Math.min(concurrency, contracts.length)) },
      worker,
    ),
  );

  // Reported in the order the contracts were chosen.
  const result: BatchResult = { succeeded: [], failed: [] };
  contracts.forEach((contract, index) => {
    const outcome = outcomes[index];
    if (outcome?.ok) result.succeeded.push(contract);
    else result.failed.push({ contract, message: outcome?.message ?? "" });
  });
  return result;
}
