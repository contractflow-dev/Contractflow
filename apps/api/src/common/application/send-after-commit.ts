/**
 * Sends an email for a record that has already been committed. If sending
 * fails, `undo` makes the record unusable (for example expires an
 * invitation), so a link nobody received never stays live, and the original
 * error is rethrown so the caller can try again.
 *
 * Emails must never be sent inside a transaction that can still roll back:
 * the recipient would get a link to a record that was never saved.
 */
export async function sendAfterCommit(
  send: () => Promise<void>,
  undo: () => Promise<void>,
  onUndoFailed: (error: unknown) => void,
): Promise<void> {
  try {
    await send();
  } catch (error) {
    try {
      await undo();
    } catch (undoError) {
      onUndoFailed(undoError);
    }
    throw error;
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
