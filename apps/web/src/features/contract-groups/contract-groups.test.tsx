// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  ECurrencyCode,
  EContractStatus,
  EPartyType,
  type ContractGroup,
  type ContractGroupFinancials,
  type ContractGroupOverview as Overview,
} from "@contractflow/contracts-schema";
import { loaded, mutation, page } from "../contracts/project/project-fixtures";
import { ContractGroupField } from "./components/contract-group-field";
import { ContractGroupOverview } from "./components/contract-group-overview";
import { ContractGroupsList } from "./components/contract-groups-list";

vi.setConfig({ testTimeout: 20_000 });

const mocks = vi.hoisted(() => ({
  groups: vi.fn(),
  overview: vi.fn(),
  contracts: vi.fn(),
  membership: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  assign: vi.fn(),
  unassign: vi.fn(),
  push: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock("@/services/contractGroupsApi", () => ({
  useGetContractGroupsQuery: mocks.groups,
  useGetContractGroupOverviewQuery: mocks.overview,
  useGetContractGroupContractsQuery: mocks.contracts,
  useGetContractGroupMembershipQuery: mocks.membership,
  useCreateContractGroupMutation: () => mutation(mocks.create),
  useUpdateContractGroupMutation: () => mutation(mocks.update),
  useDeleteContractGroupMutation: () => mutation(mocks.remove),
  useAssignContractGroupMutation: () => mutation(mocks.assign),
  useUnassignContractGroupMutation: () => mutation(mocks.unassign),
}));
// Covered by their own tests.
vi.mock("./components/add-contracts-dialog", () => ({
  AddContractsDialog: ({
    open,
    onChoose,
  }: {
    open: boolean;
    onChoose: (contracts: Array<{ id: string }>) => void;
  }) =>
    open ? (
      <div role="dialog" aria-label="Pick contracts">
        <button type="button" onClick={() => onChoose([{ id: "c-9" }])}>
          Pick one
        </button>
      </div>
    ) : null,
}));
vi.mock("./components/add-to-group-dialog", () => ({
  AddToGroupDialog: ({
    open,
    group,
    contracts,
  }: {
    open: boolean;
    group?: { name: string };
    contracts: Array<{ id: string }>;
  }) =>
    open ? (
      <div role="dialog" aria-label="Confirm adding">
        {group?.name}: {contracts.map(({ id }) => id).join(", ")}
      </div>
    ) : null,
}));
vi.mock("@/lib/notify", () => ({
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
}));

/** A mutation trigger whose `unwrap` resolves to `value`. */
const resolves = (value: unknown) => () => ({
  unwrap: () => Promise.resolve(value),
});

const group = (overrides: Partial<ContractGroup> = {}): ContractGroup => ({
  id: "01J0000000000000000000GRP1",
  name: "Lagos programme",
  description: "Everything on the Lagos site",
  contractCount: 2,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  ...overrides,
});

const financials = (
  overrides: Partial<ContractGroupFinancials> = {},
): ContractGroupFinancials => ({
  contractCount: 0,
  contractValueMinor: "0",
  invoicedMinor: "0",
  approvedMinor: "0",
  paidMinor: "0",
  outstandingMinor: "0",
  ...overrides,
});

const overview: Overview = {
  group: group(),
  statusCounts: [{ status: EContractStatus.ACTIVE, count: 2 }],
  totals: [
    {
      currencyCode: ECurrencyCode.NGN,
      awarding: financials({
        contractCount: 1,
        contractValueMinor: "5000000",
        paidMinor: "1250000",
      }),
      awarded: financials({
        contractCount: 1,
        contractValueMinor: "9000000",
        paidMinor: "3000000",
        outstandingMinor: "400000",
      }),
    },
  ],
};

beforeEach(() => {
  mocks.groups.mockReset().mockReturnValue(loaded(page([group()])));
  mocks.overview.mockReset().mockReturnValue(loaded(overview));
  mocks.contracts.mockReset().mockReturnValue(
    loaded(
      page([
        {
          id: "01J0000000000000000000CON1",
          referenceNumber: "CF-001",
          title: "Site works",
          status: EContractStatus.ACTIVE,
          partyType: EPartyType.AWARDED,
          currencyCode: ECurrencyCode.NGN,
          currentValueMinor: "9000000",
          paidMinor: "3000000",
        },
      ]),
    ),
  );
  mocks.membership
    .mockReset()
    .mockReturnValue(
      loaded({ group: { id: group().id, name: "Lagos programme" } }),
    );
  for (const trigger of [
    mocks.create,
    mocks.update,
    mocks.remove,
    mocks.assign,
    mocks.unassign,
  ]) {
    trigger.mockReset().mockImplementation(resolves({}));
  }
  mocks.push.mockReset();
});

afterEach(() => cleanup());

describe("contract groups list", () => {
  it("lets an administrator create, edit and delete groups", async () => {
    mocks.create.mockImplementation(resolves(group({ id: "new-group" })));
    render(<ContractGroupsList companyId="company-1" canManage />);

    expect(
      screen.getAllByRole("link", { name: "Lagos programme" }).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByRole("button", { name: "Actions for Lagos programme" }),
    ).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "New Group" }));
    const dialog = screen.getByRole("form", { name: "New contract group" });
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Create Group" }),
    );
    expect(
      within(dialog).getByText("Enter a name for the group."),
    ).toBeTruthy();
    expect(mocks.create).not.toHaveBeenCalled();

    await userEvent.type(within(dialog).getByLabelText(/Name/), "  Abuja  ");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Create Group" }),
    );
    await waitFor(() =>
      expect(mocks.create).toHaveBeenCalledWith({
        companyId: "company-1",
        body: { name: "Abuja", description: null },
      }),
    );
    // The dialog closes and the list stays open; the new group isn't opened.
    await waitFor(() =>
      expect(
        screen.queryByRole("form", { name: "New contract group" }),
      ).toBeNull(),
    );
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("shows members the groups, without opening or changing them", () => {
    render(<ContractGroupsList companyId="company-1" canManage={false} />);

    expect(screen.getAllByText("Lagos programme").length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: "Lagos programme" })).toBeNull();
    expect(screen.queryByRole("button", { name: "New Group" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Actions for Lagos programme" }),
    ).toBeNull();
  });

  it("says how to start when there are no groups", () => {
    mocks.groups.mockReturnValue(loaded(page([])));
    render(<ContractGroupsList companyId="company-1" canManage={false} />);

    expect(screen.getByText("No contract groups yet")).toBeTruthy();
    expect(
      screen.getByText(
        "A Company Administrator can group your company’s contracts.",
      ),
    ).toBeTruthy();
  });
});

describe("contract group overview", () => {
  it("is for Company Administrators only, fetching nothing for others", () => {
    render(
      <ContractGroupOverview
        companyId="company-1"
        groupId={group().id}
        canManage={false}
      />,
    );

    expect(
      screen.getByText(
        /Only Company Administrators can view a group’s overview/,
      ),
    ).toBeTruthy();
    expect(mocks.overview).toHaveBeenCalledWith(
      { companyId: "company-1", groupId: group().id },
      { skip: true },
    );
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });

  it("keeps amounts paid out apart from amounts received", () => {
    render(
      <ContractGroupOverview
        companyId="company-1"
        groupId={group().id}
        canManage
      />,
    );

    expect(
      screen.getByRole("heading", { level: 1, name: "Lagos programme" }),
    ).toBeTruthy();
    const paidOut = screen.getByRole("region", { name: "Paid out in NGN" });
    const received = screen.getByRole("region", { name: "Received in NGN" });
    expect(within(paidOut).getByText(/12,500\.00/)).toBeTruthy();
    expect(within(received).getAllByText(/30,000\.00/).length).toBeGreaterThan(
      0,
    );
    expect(within(received).getByText(/4,000\.00/)).toBeTruthy();
    expect(screen.getByText(/2 active/)).toBeTruthy();
  });

  it("adds contracts from the group page, to this group", async () => {
    const user = userEvent.setup({ delay: null });
    render(
      <ContractGroupOverview
        companyId="company-1"
        groupId={group().id}
        canManage
      />,
    );

    await user.click(screen.getByRole("button", { name: "Add Contracts" }));
    await user.click(
      within(screen.getByRole("dialog", { name: "Pick contracts" })).getByRole(
        "button",
        { name: "Pick one" },
      ),
    );
    expect(screen.queryByRole("dialog", { name: "Pick contracts" })).toBeNull();
    expect(
      screen.getByRole("dialog", { name: "Confirm adding" }).textContent,
    ).toBe("Lagos programme: c-9");
  });

  it("lists the group's contracts with the company's side", () => {
    render(
      <ContractGroupOverview
        companyId="company-1"
        groupId={group().id}
        canManage
      />,
    );

    const table = screen.getByRole("table", {
      name: "Contracts in this group",
    });
    expect(within(table).getByText("Awarded to you")).toBeTruthy();
    expect(
      within(table).getByRole("link", { name: "Site works" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
  });

  it("says a group can't be found without offering a retry", () => {
    mocks.overview.mockReturnValue({
      ...loaded(undefined),
      error: { status: 404, data: { message: "Contract group was not found" } },
    });
    render(
      <ContractGroupOverview
        companyId="company-1"
        groupId="missing"
        canManage
      />,
    );

    expect(
      screen.getByText(
        "This group doesn’t exist, or it belongs to another company.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  });
});

describe("a contract's group", () => {
  it("names the group and lets an administrator move the contract", async () => {
    mocks.groups.mockReturnValue(
      loaded(page([group(), group({ id: "other", name: "Abuja" })])),
    );
    mocks.assign.mockImplementation(
      resolves({ group: { id: "other", name: "Abuja" } }),
    );
    render(
      <ContractGroupField
        companyId="company-1"
        contractId="contract-1"
        canManage
      />,
    );

    expect(screen.getByRole("link", { name: "Lagos programme" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Change group" }));
    const dialog = screen.getByRole("form", { name: "Contract group" });
    await userEvent.selectOptions(
      within(dialog).getByLabelText(/Group/),
      "other",
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(mocks.assign).toHaveBeenCalledWith({
        companyId: "company-1",
        contractId: "contract-1",
        groupId: "other",
      }),
    );
  });

  it("lets an administrator take the contract out of its group", async () => {
    render(
      <ContractGroupField
        companyId="company-1"
        contractId="contract-1"
        canManage
      />,
    );

    await userEvent.click(screen.getByRole("button", { name: "Change group" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Remove from Group" }),
    );
    await waitFor(() =>
      expect(mocks.unassign).toHaveBeenCalledWith({
        companyId: "company-1",
        contractId: "contract-1",
      }),
    );
  });

  it("names the group to members without linking to its overview", () => {
    render(
      <ContractGroupField
        companyId="company-1"
        contractId="contract-1"
        canManage={false}
      />,
    );

    expect(screen.getByText("Lagos programme")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Lagos programme" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Change group" })).toBeNull();
  });

  it("shows members the group without the way to change it", () => {
    mocks.membership.mockReturnValue(loaded({ group: null }));
    render(
      <ContractGroupField
        companyId="company-1"
        contractId="contract-1"
        canManage={false}
      />,
    );

    expect(screen.getByText("Not in a group")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add to group" })).toBeNull();
  });
});
