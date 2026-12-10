// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EContractStatus } from "@contractflow/contracts-schema";
import { loaded, page } from "../contracts/project/project-fixtures";
import { AddContractsDialog } from "./components/add-contracts-dialog";

vi.setConfig({ testTimeout: 20_000 });
// jsdom has no PointerEvent, which the checkbox dispatches when pressed.
window.PointerEvent ??= MouseEvent as unknown as typeof PointerEvent;

const mocks = vi.hoisted(() => ({
  contracts: vi.fn(),
  members: vi.fn(),
}));

vi.mock("@/services/contractApi", () => ({
  useGetContractsQuery: mocks.contracts,
}));
vi.mock("@/services/contractGroupsApi", () => ({
  useGetContractGroupContractsQuery: mocks.members,
}));

const contract = (
  id: string,
  ref: string,
  deletedAt: string | null = null,
) => ({
  id,
  referenceNumber: ref,
  title: `${ref} works`,
  status: EContractStatus.ACTIVE,
  deletedAt,
});
const firstPage = [
  contract("c-1", "CTR-001"),
  contract("c-2", "CTR-002"),
  contract("c-old", "CTR-OLD", "2026-06-01T00:00:00.000Z"),
];
const secondPage = [contract("c-3", "CTR-003")];

function setup() {
  const onChoose = vi.fn();
  const user = userEvent.setup({ delay: null });
  render(
    <AddContractsDialog
      companyId="company-1"
      group={{ id: "g-1", name: "Lagos" }}
      open
      onOpenChange={vi.fn()}
      onChoose={onChoose}
    />,
  );
  return { user, onChoose };
}
const box = (name: string) =>
  within(screen.getByRole("table", { name: "Contracts to add" })).getByRole(
    "checkbox",
    { name },
  );

beforeEach(() => {
  mocks.contracts.mockReset().mockImplementation(({ page: number }) =>
    loaded({
      ...page(number === 2 ? secondPage : firstPage, 4),
      meta: {
        totalItems: 4,
        itemCount: number === 2 ? 1 : 3,
        itemsPerPage: 3,
        totalPages: 2,
        currentPage: number,
      },
    }),
  );
  mocks.members.mockReset().mockReturnValue(loaded(page([{ id: "c-2" }])));
});
afterEach(cleanup);

describe("AddContractsDialog", () => {
  it("locks contracts already in the group and leaves out archived ones", () => {
    setup();
    expect(box("Select CTR-002").getAttribute("aria-checked")).toBe("true");
    expect(box("Select CTR-002").getAttribute("aria-disabled")).toBe("true");
    expect(
      screen.queryByRole("checkbox", { name: "Select CTR-OLD" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Next" }).hasAttribute("disabled"),
    ).toBe(true);
  });

  it("keeps choices across pages and hands them on", async () => {
    const { user, onChoose } = setup();
    await user.click(box("Select CTR-001"));
    expect(screen.getByText("1 selected")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Go to next page" }));
    expect(mocks.contracts).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 2 }),
    );
    await user.click(box("Select CTR-003"));
    expect(screen.getByText("2 selected")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(onChoose).toHaveBeenCalledWith([
      { id: "c-1", referenceNumber: "CTR-001", title: "CTR-001 works" },
      { id: "c-3", referenceNumber: "CTR-003", title: "CTR-003 works" },
    ]);
  });

  it("searches the company's contracts", async () => {
    const { user } = setup();
    await user.type(screen.getByLabelText("Search contracts"), "jetty{Enter}");
    expect(mocks.contracts).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: "jetty", page: 1 }),
    );
  });
});
