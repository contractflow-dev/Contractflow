import { describe, expect, it, vi } from 'vitest';
import { sendAfterCommit } from './send-after-commit';

describe('sendAfterCommit', () => {
  it('does not undo a delivered email', async () => {
    const undo = vi.fn(async () => undefined);
    await sendAfterCommit(async () => undefined, undo, vi.fn());
    expect(undo).not.toHaveBeenCalled();
  });

  it('undoes the record and rethrows when sending fails', async () => {
    const failure = new Error('SMTP down');
    const undo = vi.fn(async () => undefined);
    await expect(
      sendAfterCommit(
        async () => {
          throw failure;
        },
        undo,
        vi.fn(),
      ),
    ).rejects.toBe(failure);
    expect(undo).toHaveBeenCalledOnce();
  });

  it('reports a failed undo and still rethrows the send error', async () => {
    const failure = new Error('SMTP down');
    const undoFailure = new Error('database down');
    const onUndoFailed = vi.fn();
    await expect(
      sendAfterCommit(
        async () => {
          throw failure;
        },
        async () => {
          throw undoFailure;
        },
        onUndoFailed,
      ),
    ).rejects.toBe(failure);
    expect(onUndoFailed).toHaveBeenCalledWith(undoFailure);
  });
});
