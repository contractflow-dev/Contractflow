import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RemoveWorkspaceDialog } from "./contract-workspace-management";

const mocks = vi.hoisted(() => ({
  impact: vi.fn(),
  mutation: () => [vi.fn(), { isLoading: false, reset: vi.fn() }],
}));

vi.mock("@/services/contractApi", () => ({
  useGetContractWorkspaceRemovalImpactQuery: mocks.impact,
  useRemoveContractWorkspaceMutation: mocks.mutation,
}));
// The dialog's content, without its portal (not rendered on the server).
vi.mock("@/components/confirm-dialog/confirm-dialog", () => ({
  ConfirmDialog: (props: {
    title: ReactNode;
    description: ReactNode;
    error?: ReactNode;
    confirmLabel: string;
    confirmDisabled?: boolean;
  }) => (
    <div
      role="alertdialog"
      data-confirm-disabled={String(Boolean(props.confirmDisabled))}
    >
      <h2>{props.title}</h2>
      <div>{props.description}</div>
      {props.error ? <p>{props.error}</p> : null}
      <button type="button">{props.confirmLabel}</button>
    </div>
  ),
}));

beforeEach(() => {
  vi.resetAllMocks();
});

describe("RemoveWorkspaceDialog", () => {
  const renderDialog = () =>
    renderToStaticMarkup(
      <RemoveWorkspaceDialog
        companyId="company-1"
        contractId="contract-1"
        contractReference="CF-2026-0142"
        workspace="finance"
        onClose={vi.fn()}
      />,
    );

  it("names the workspace and says how many roles and invitations end, across companies", () => {
    mocks.impact.mockReturnValue({
      currentData: {
        workspace: "finance",
        activeRoleAssignmentCount: 3,
        workspaceAdminCount: 1,
        pendingRoleInvitationCount: 2,
      },
      isFetching: false,
    });

    const markup = renderDialog();

    expect(mocks.impact).toHaveBeenCalledWith(
      {
        companyId: "company-1",
        contractId: "contract-1",
        workspace: "finance",
      },
      { refetchOnMountOrArgChange: true },
    );
    expect(markup).toContain("Remove the Finance workspace?");
    expect(markup).toContain(
      "3 contract roles, including 1 workspace administrator, will be revoked and 2 pending role invitations will be revoked, for every company on the contract.",
    );
    expect(markup).toContain("records, documents and history are kept");
    expect(markup).toContain('data-confirm-disabled="false"');
  });

  it("says plainly when nobody is affected", () => {
    mocks.impact.mockReturnValue({
      currentData: {
        workspace: "finance",
        activeRoleAssignmentCount: 0,
        workspaceAdminCount: 0,
        pendingRoleInvitationCount: 0,
      },
      isFetching: false,
    });

    expect(renderDialog()).toContain(
      "Nobody holds a role in it and no role invitations are pending.",
    );
  });

  it("can't be confirmed until the impact is known", () => {
    mocks.impact.mockReturnValue({ currentData: undefined, isFetching: true });

    const markup = renderDialog();

    expect(markup).toContain("Checking who has access…");
    expect(markup).toContain('data-confirm-disabled="true"');
  });

  it("shows the API's reason when the impact can't be checked", () => {
    mocks.impact.mockReturnValue({
      currentData: undefined,
      isFetching: false,
      error: {
        status: 403,
        data: {
          message: "Only a Company Administrator can manage this contract.",
        },
      },
    });

    const markup = renderDialog();

    expect(markup).toContain(
      "Only a Company Administrator can manage this contract.",
    );
    expect(markup).toContain('data-confirm-disabled="true"');
  });
});
