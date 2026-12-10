// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ContractGroup } from "@contractflow/contracts-schema";
import { loaded, page } from "../contracts/project/project-fixtures";
import { AddToGroupDialog } from "./components/add-to-group-dialog";

vi.setConfig({ testTimeout: 20_000 });

const mocks = vi.hoisted(() => ({
  groups: vi.fn(),
  assign: vi.fn(),
  dispatch: vi.fn(),
  notify: vi.fn(),
}));

vi.mock("@/services/contractGroupsApi", () => ({
  useGetContractGroupsQuery: mocks.groups,
  useAssignContractGroupInBatchMutation: () => [mocks.assign],
  refreshContractGroups: () => ({ type: "refresh-groups" }),
}));
vi.mock("@/store/hooks", () => ({ useAppDispatch: () => mocks.dispatch }));
vi.mock("@/lib/notify", () => ({ notifySuccess: mocks.notify }));

const group = (id: string, name: string): ContractGroup => ({
  id,
  name,
  description: null,
  contractCount: 0,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
});
const contracts = [
  { id: "c-1", referenceNumber: "CTR-001", title: "Pipeline" },
  { id: "c-2", referenceNumber: "CTR-002", title: "Jetty" },
  { id: "c-3", referenceNumber: "CTR-003", title: "Camp" },
];
/** A mutation result whose `unwrap` settles as given. */
const settles = (outcome: "ok" | { status: number; message: string }) => ({
  unwrap: () =>
    outcome === "ok"
      ? Promise.resolve({ group: null })
      : Promise.reject({
          status: outcome.status,
          data: { message: outcome.message },
        }),
});

function setup(props: Partial<Parameters<typeof AddToGroupDialog>[0]> = {}) {
  const onOpenChange = vi.fn();
  const onAdded = vi.fn();
  const user = userEvent.setup({ delay: null });
  render(
    <AddToGroupDialog
      companyId="company-1"
      contracts={contracts}
      open
      onOpenChange={onOpenChange}
      onAdded={onAdded}
      {...props}
    />,
  );
  return { user, onOpenChange, onAdded };
}

beforeEach(() => {
  mocks.groups
    .mockReset()
    .mockReturnValue(
      loaded(page([group("g-1", "Lagos"), group("g-2", "Abuja")])),
    );
  mocks.assign.mockReset().mockImplementation(() => settles("ok"));
  mocks.dispatch.mockReset();
  mocks.notify.mockReset();
});
afterEach(cleanup);

describe("AddToGroupDialog", () => {
  it("sends one request per contract, with its own contract, then refreshes once", async () => {
    const { user, onOpenChange, onAdded } = setup();
    expect(screen.getByText(/moves to this one/)).toBeTruthy();

    await user.selectOptions(screen.getByLabelText(/Group/), "g-2");
    await user.click(screen.getByRole("button", { name: "Add 3 contracts" }));

    await vi.waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(mocks.assign.mock.calls.map(([arg]) => arg)).toEqual([
      { companyId: "company-1", contractId: "c-1", groupId: "g-2" },
      { companyId: "company-1", contractId: "c-2", groupId: "g-2" },
      { companyId: "company-1", contractId: "c-3", groupId: "g-2" },
    ]);
    expect(mocks.dispatch).toHaveBeenCalledTimes(1);
    expect(onAdded).toHaveBeenCalledWith(contracts);
    expect(mocks.notify).toHaveBeenCalledWith(
      "Contracts added",
      "3 contracts added to Abuja.",
    );
  });

  it("asks for a group before sending anything", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "Add 3 contracts" }));
    expect(screen.getByText("Choose a group.")).toBeTruthy();
    expect(mocks.assign).not.toHaveBeenCalled();
  });

  it("lists the contracts that couldn't be added, and why", async () => {
    mocks.assign.mockImplementation(({ contractId }: { contractId: string }) =>
      settles(
        contractId === "c-2"
          ? { status: 404, message: "Contract was not found" }
          : "ok",
      ),
    );
    const { user, onOpenChange, onAdded } = setup({
      group: { id: "g-1", name: "Lagos" },
    });
    expect(mocks.groups).toHaveBeenCalledWith(expect.anything(), {
      skip: true,
    });

    await user.click(screen.getByRole("button", { name: "Add 3 contracts" }));

    const failed = await screen.findByRole("list", {
      name: "Contracts not added",
    });
    expect(within(failed).getByText("CTR-002 · Jetty")).toBeTruthy();
    expect(within(failed).getByText("Contract was not found")).toBeTruthy();
    expect(
      screen.getByText(
        /2 contracts added to Lagos\. 1 contract couldn’t be added\./,
      ),
    ).toBeTruthy();
    expect(onAdded).toHaveBeenCalledWith([contracts[0], contracts[2]]);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it("points to creating a group when the company has none", () => {
    mocks.groups.mockReturnValue(loaded(page([])));
    setup();
    expect(screen.getByRole("link", { name: "Create a group" })).toBeTruthy();
  });
});
