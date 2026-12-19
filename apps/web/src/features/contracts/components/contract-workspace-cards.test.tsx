// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ContractWorkspaceCards } from "./contract-workspace-cards";

const mocks = vi.hoisted(() => ({
  workspaces: vi.fn(),
  access: vi.fn(),
  permissions: vi.fn(),
  add: vi.fn(),
  addState: { isLoading: false, error: undefined as unknown },
  notify: vi.fn(),
}));

vi.mock("@/services/contractApi", () => ({
  useGetContractWorkspacesQuery: mocks.workspaces,
  useGetContractWorkspaceAccessQuery: mocks.access,
  useGetContractLifecyclePermissionsQuery: mocks.permissions,
  useAddContractWorkspaceMutation: () => [mocks.add, mocks.addState],
}));
vi.mock("@/lib/notify", () => ({ notifySuccess: mocks.notify }));
// Covered by its own tests.
vi.mock("./contract-workspace-management", () => ({
  RemoveWorkspaceDialog: ({ workspace }: { workspace: string }) => (
    <div role="alertdialog">Remove {workspace}?</div>
  ),
}));

const entry = (workspace: string, changes = {}) => ({
  workspace,
  hasAccess: false,
  roles: [],
  isWorkspaceAdmin: false,
  canManageTeam: false,
  ...changes,
});

const show = (props = {}) =>
  render(
    <ContractWorkspaceCards
      companyId="company-1"
      contractId="contract-1"
      contractReference="CF-2026-0142"
      archived={false}
      canAssignRoles={false}
      {...props}
    />,
  );
const cards = () => screen.getAllByRole("listitem");
const titles = () =>
  screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.addState = { isLoading: false, error: undefined };
  mocks.add.mockReturnValue({ unwrap: () => Promise.resolve() });
  mocks.workspaces.mockReturnValue({
    currentData: ["finance", "project", "hse"],
  });
  mocks.access.mockReturnValue({
    currentData: {
      workspaces: [
        entry("project"),
        entry("hse", {
          hasAccess: true,
          roles: ["HSE Officer"],
          isWorkspaceAdmin: true,
        }),
        entry("finance"),
      ],
    },
  });
  mocks.permissions.mockReturnValue({ currentData: { canManage: false } });
});
afterEach(cleanup);

describe("ContractWorkspaceCards", () => {
  it("shows each workspace once, those the viewer can open first", () => {
    show();
    expect(titles()).toEqual(["HSE", "Project", "Finance"]);

    const [hse, project] = cards();
    expect(hse.textContent).toContain("HSE Officer · Workspace Admin");
    expect(
      within(hse)
        .getByRole("link", { name: "Open workspace: HSE" })
        .getAttribute("href"),
    ).toBe("/dashboards/contracts/contract-1/workspaces/hse");
    // Said in words, not by colour alone, with whom to ask.
    expect(project.textContent).toContain("Your roleNone yet");
    expect(project.textContent).toContain("Ask a Company Administrator");
    expect(within(project).queryByRole("link")).toBeNull();
  });

  it("offers a role to assign only to those who can, and never a way in", () => {
    show({ canAssignRoles: true });
    const project = cards()[1];
    const links = within(project).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/dashboards/contracts/contract-1/roles",
    ]);
    expect(project.textContent).not.toContain("Ask a Company Administrator");
  });

  it("shows no actions to someone who can't manage the contract", () => {
    mocks.workspaces.mockReturnValue({ currentData: ["project"] });
    show();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("lets a manager add only a missing workspace, and says nobody has access yet", async () => {
    mocks.permissions.mockReturnValue({ currentData: { canManage: true } });
    mocks.workspaces.mockReturnValue({ currentData: ["project", "hse"] });
    const user = userEvent.setup({ delay: null });
    show();
    await user.click(screen.getByRole("button", { name: "Add workspace" }));
    const items = await screen.findAllByRole("menuitem");
    expect(items.map((item) => item.textContent)).toEqual(["Finance"]);
    await user.click(items[0]);
    expect(mocks.add).toHaveBeenCalledWith({
      companyId: "company-1",
      contractId: "contract-1",
      workspace: "finance",
    });
    await waitFor(() =>
      expect(mocks.notify).toHaveBeenCalledWith(
        "Finance workspace added",
        expect.stringContaining("Nobody has access yet"),
      ),
    );
  });

  it("hides Add workspace when the contract uses them all", () => {
    mocks.permissions.mockReturnValue({ currentData: { canManage: true } });
    show();
    expect(screen.queryByRole("button", { name: "Add workspace" })).toBeNull();
  });

  it("asks before removing a workspace, from its own menu", async () => {
    mocks.permissions.mockReturnValue({ currentData: { canManage: true } });
    const user = userEvent.setup({ delay: null });
    show();
    await user.click(
      screen.getByRole("button", { name: "Actions for the Finance workspace" }),
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Remove workspace" }),
    );
    expect((await screen.findByRole("alertdialog")).textContent).toBe(
      "Remove finance?",
    );
  });

  it("only lists the workspaces of an archived contract", () => {
    mocks.permissions.mockReturnValue({ currentData: { canManage: true } });
    mocks.access.mockReturnValue({ currentData: undefined });
    show({ archived: true, canAssignRoles: true });
    expect(mocks.access).toHaveBeenLastCalledWith(
      { companyId: "company-1", contractId: "contract-1" },
      { skip: true },
    );
    expect(titles()).toEqual(["Project", "HSE", "Finance"]);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(/while the contract is archived/)).toBeTruthy();
  });

  it("explains an empty contract, and how to start, to a manager", () => {
    mocks.workspaces.mockReturnValue({ currentData: [] });
    show();
    expect(
      screen.getByText("This contract has no workspaces yet."),
    ).toBeTruthy();
    cleanup();
    mocks.permissions.mockReturnValue({ currentData: { canManage: true } });
    show();
    expect(screen.getByText(/Add one to start using it/)).toBeTruthy();
  });

  it("loads, fails and retries each request on its own", () => {
    mocks.workspaces.mockReturnValue({ isLoading: true });
    show();
    expect(
      screen.getByRole("status", { name: "Loading contract workspaces" }),
    ).toBeTruthy();
    cleanup();

    const refetch = vi.fn();
    mocks.workspaces.mockReturnValue({ currentData: ["project"] });
    mocks.access.mockReturnValue({ error: { status: 500 }, refetch });
    show();
    // The list stays; without the answer, it claims neither access nor none.
    expect(titles()).toEqual(["Project"]);
    expect(screen.queryByText("None yet")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it("shows why a workspace couldn't be added", () => {
    mocks.addState = {
      isLoading: false,
      error: { status: 409, data: { message: "It was just added." } },
    };
    show();
    expect(screen.getByRole("alert").textContent).toBe("It was just added.");
  });
});
