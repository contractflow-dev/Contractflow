import { beforeEach, describe, expect, it, vi } from "vitest";

const add = vi.hoisted(() => vi.fn((options?: { id?: string }) => options?.id));
const close = vi.hoisted(() => vi.fn());

vi.mock("@workspace/ui/components/toast", () => ({
  createToastManager: () => ({ add, close }),
}));

import { notifyError, notifyInfo, notifySuccess } from "./notify";

describe("notifySuccess", () => {
  beforeEach(() => add.mockClear());

  it("adds a success toast with a short timeout", () => {
    notifySuccess("Member removed", "Ada Obi no longer has access.");

    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "success",
        title: "Member removed",
        description: "Ada Obi no longer has access.",
        timeout: 5000,
      }),
    );
  });

  it("offers an action such as Undo, closing the toast when pressed", () => {
    const undo = vi.fn();
    const id = notifySuccess("Contracts added", "3 added to Lagos.", {
      action: { label: "Undo", onClick: undo },
    });

    const options = add.mock.lastCall![0] as {
      timeout: number;
      actionProps: { children: string; onClick: () => void };
    };
    // Longer than a plain success, so there's time to reach the button.
    expect(options.timeout).toBe(10_000);
    expect(options.actionProps.children).toBe("Undo");
    options.actionProps.onClick();
    expect(close).toHaveBeenCalledWith(id);
    expect(undo).toHaveBeenCalledOnce();
  });

  it("adds no action button without one", () => {
    notifySuccess("Member removed");
    expect(add.mock.lastCall![0]).toMatchObject({ actionProps: undefined });
  });

  it("reuses one id for the same message so repeats don't stack", () => {
    const first = notifySuccess("Workspaces updated");
    const second = notifySuccess("Workspaces updated");
    const other = notifySuccess("Contract details saved");

    expect(first).toBe(second);
    expect(other).not.toBe(first);
  });
});

describe("notifyError", () => {
  beforeEach(() => add.mockClear());

  it("announces errors assertively with the API's message", () => {
    notifyError(
      { status: 403, data: {} },
      "Unable to restore contract.",
      "Restore failed",
    );

    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "error",
        title: "Restore failed",
        description: "You do not have permission to perform this action.",
        priority: "high",
        timeout: 8000,
      }),
    );
  });

  it("never shows a server error's internal details", () => {
    notifyError(
      { status: 500, data: { message: "QueryFailedError: deadlock" } },
      "Unable to restore contract.",
    );

    const [{ description }] = add.mock.calls[0] as unknown as [
      { description: string },
    ];
    expect(description).not.toContain("deadlock");
    expect(description).toContain("Unable to restore contract.");
  });
});

describe("notifyInfo", () => {
  beforeEach(() => add.mockClear());

  it("adds a neutral information toast", () => {
    notifyInfo("Selection cleared", "The filters changed.");
    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "info",
        title: "Selection cleared",
        description: "The filters changed.",
      }),
    );
  });
});
