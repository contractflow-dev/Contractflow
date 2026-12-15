// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useRemoveFromGroups } from "./group-changes";

const mocks = vi.hoisted(() => ({
  assign: vi.fn(),
  unassign: vi.fn(),
  dispatch: vi.fn(),
  notifySuccess: vi.fn(),
  notifyInfo: vi.fn(),
  addToast: vi.fn(),
  /** Each contract's group now; a contract left out can't be read. */
  current: {} as Record<string, { id: string; name: string } | null>,
}));

const ok = () => ({ unwrap: () => Promise.resolve({ group: null }) });
vi.mock("@/services/contractGroupsApi", () => ({
  useAssignContractGroupInBatchMutation: () => [mocks.assign],
  useUnassignContractGroupInBatchMutation: () => [mocks.unassign],
  useLazyGetContractGroupMembershipQuery: () => [
    ({ contractId }: { contractId: string }) => ({
      unwrap: () =>
        contractId in mocks.current
          ? Promise.resolve({ group: mocks.current[contractId] })
          : Promise.reject({ status: 500, data: {} }),
    }),
  ],
  refreshContractGroups: () => ({ type: "refresh-groups" }),
}));
vi.mock("@/store/hooks", () => ({ useAppDispatch: () => mocks.dispatch }));
vi.mock("@/lib/notify", () => ({
  notifySuccess: mocks.notifySuccess,
  notifyInfo: mocks.notifyInfo,
  toastManager: { add: mocks.addToast },
}));

const contracts = [
  { id: "c-1", referenceNumber: "CTR-001", title: "Pipeline" },
  { id: "c-2", referenceNumber: "CTR-002", title: "Jetty" },
  { id: "c-3", referenceNumber: "CTR-003", title: "Camp" },
];
const remove = () =>
  renderHook(() => useRemoveFromGroups("company-1")).result.current;

beforeEach(() => {
  mocks.assign.mockReset().mockImplementation(ok);
  mocks.unassign.mockReset().mockImplementation(ok);
  mocks.dispatch.mockReset();
  mocks.notifySuccess.mockReset();
  mocks.notifyInfo.mockReset();
  mocks.addToast.mockReset();
  mocks.current = {
    "c-1": { id: "g-1", name: "Lagos" },
    "c-2": null,
    "c-3": { id: "g-2", name: "Abuja" },
  };
});

describe("removing contracts from their groups", () => {
  it("removes only those in a group, at once, and says what happened", async () => {
    const progress = vi.fn();
    const removed = await remove()(contracts, progress);

    expect(mocks.unassign.mock.calls.map(([arg]) => arg)).toEqual([
      { companyId: "company-1", contractId: "c-1" },
      { companyId: "company-1", contractId: "c-3" },
    ]);
    expect(removed.map(({ id }) => id)).toEqual(["c-1", "c-3"]);
    expect(progress).toHaveBeenLastCalledWith(2, 2);
    expect(mocks.dispatch).toHaveBeenCalledTimes(1);
    expect(mocks.notifySuccess).toHaveBeenCalledWith(
      "Removed from groups",
      "2 contracts removed from their groups. 1 contract wasn’t in a group.",
      { action: { label: "Undo", onClick: expect.any(Function) } },
    );
  });

  it("puts each back in its own group on Undo", async () => {
    await remove()(contracts);
    const [, , { action }] = mocks.notifySuccess.mock.calls[0];
    action.onClick();

    await vi.waitFor(() =>
      expect(mocks.notifySuccess).toHaveBeenLastCalledWith(
        "Change undone",
        "2 contracts back in their earlier group.",
      ),
    );
    expect(mocks.assign.mock.calls.map(([arg]) => arg)).toEqual([
      { companyId: "company-1", contractId: "c-1", groupId: "g-1" },
      { companyId: "company-1", contractId: "c-3", groupId: "g-2" },
    ]);
  });

  it("sends nothing when none is in a group", async () => {
    mocks.current = { "c-1": null, "c-2": null, "c-3": null };
    expect(await remove()(contracts)).toEqual([]);
    expect(mocks.unassign).not.toHaveBeenCalled();
    expect(mocks.notifyInfo).toHaveBeenCalledWith(
      "Nothing to remove",
      "None of these contracts is in a group.",
    );
  });

  it("names the contracts it couldn't remove, and keeps Undo for the rest", async () => {
    mocks.unassign.mockImplementation(
      ({ contractId }: { contractId: string }) => ({
        unwrap: () =>
          contractId === "c-3"
            ? Promise.reject({ status: 403, data: { message: "Not allowed" } })
            : Promise.resolve(),
      }),
    );
    const removed = await remove()(contracts);

    expect(removed.map(({ id }) => id)).toEqual(["c-1"]);
    expect(mocks.addToast).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "error",
        title: "Some contracts weren’t removed",
        description: "1 contract done. 1 contract not: CTR-003: Not allowed.",
        timeout: 0,
      }),
    );
    expect(mocks.notifySuccess).toHaveBeenCalledWith(
      "Removed from groups",
      expect.any(String),
      { action: { label: "Undo", onClick: expect.any(Function) } },
    );
  });

  it("still removes a contract whose group couldn't be read", async () => {
    delete mocks.current["c-2"];
    await remove()(contracts);
    expect(mocks.unassign.mock.calls.map(([arg]) => arg.contractId)).toEqual([
      "c-1",
      "c-2",
      "c-3",
    ]);
  });
});
