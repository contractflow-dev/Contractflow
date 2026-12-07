import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EContractStatus } from "@contractflow/contracts-schema";
import type { Contract } from "@/services/contractApi";
import { ContractLifecycleManagement } from "./contract-lifecycle-management";

const mocks = vi.hoisted(() => ({
  permissions: { canManage: true, canTransition: false } as Record<
    string,
    boolean
  >,
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("./contract-archive", () => ({ ArchiveContractDialog: () => null }));
vi.mock("@/services/contractApi", () => ({
  useGetContractLifecyclePermissionsQuery: () => ({
    isLoading: false,
    isError: false,
    data: mocks.permissions,
  }),
  useGetContractPartyInvitationsQuery: () => ({ currentData: [] }),
  useTransitionContractMutation: () => [vi.fn(), { isLoading: false }],
  useCreateContractPartyInvitationMutation: () => [
    vi.fn(),
    { isLoading: false },
  ],
  useRevokeContractPartyInvitationMutation: () => [
    vi.fn(),
    { isLoading: false },
  ],
}));

const contract = {
  id: "contract-1",
  referenceNumber: "CTR-001",
  title: "Pipeline maintenance",
  status: EContractStatus.ACTIVE,
  deletedAt: null,
} as Contract;

const render = (overrides: Partial<Contract> = {}) =>
  renderToStaticMarkup(
    <ContractLifecycleManagement
      companyId="company-1"
      contract={{ ...contract, ...overrides }}
      part="manage"
    />,
  );

describe("Manage contract", () => {
  beforeEach(() => {
    mocks.permissions = { canManage: true, canTransition: false };
  });

  it("sends the managing company to the edit page instead of an inline form", () => {
    const markup = render();
    expect(markup).toMatch(
      /<a[^>]*href="\/dashboards\/contracts\/contract-1\/edit"[^>]*>Edit contract<\/a>/,
    );
    expect(markup).not.toContain("Save details");
  });

  it("offers no edit to someone who can only change the status", () => {
    mocks.permissions = { canManage: false, canTransition: true };
    expect(render()).not.toContain("Edit contract");
  });

  it("offers no edit on an archived contract", () => {
    expect(render({ deletedAt: "2026-06-01T00:00:00.000Z" })).not.toContain(
      ">Edit contract<",
    );
  });
});

describe("Party invitations", () => {
  const renderInvitations = () =>
    renderToStaticMarkup(
      <ContractLifecycleManagement
        companyId="company-1"
        contract={contract}
        part="invitations"
      />,
    );

  it("offers company invitations to whoever may invite", () => {
    mocks.permissions = {
      canManage: true,
      canTransition: false,
      canInviteParties: true,
    };
    const markup = renderInvitations();
    expect(markup).toContain("Company invitations");
    expect(markup).toContain("Invite Company");
  });

  it("offers no invitations to someone the API won't let invite", () => {
    mocks.permissions = {
      canManage: true,
      canTransition: false,
      canInviteParties: false,
    };
    const markup = renderInvitations();
    expect(markup).not.toContain("Invite Company");
    expect(markup).not.toContain("Company invitations");
  });

  it("shows no empty Manage card to someone who may only invite", () => {
    mocks.permissions = {
      canManage: false,
      canTransition: false,
      canInviteParties: true,
    };
    expect(render()).not.toContain("Manage contract");
  });
});

describe("Contract status changes", () => {
  const renderStatus = (status: EContractStatus) =>
    renderToStaticMarkup(
      <ContractLifecycleManagement
        companyId="company-1"
        contract={{ ...contract, status }}
        part="manage"
      />,
    );

  beforeEach(() => {
    mocks.permissions = { canManage: false, canTransition: true };
  });

  it("offers practical completion and completion on an active contract", () => {
    const markup = renderStatus(EContractStatus.ACTIVE);
    expect(markup).toContain("Record practical completion");
    expect(markup).toContain(">Complete<");
    expect(markup).toContain(">Suspend<");
  });

  it("offers only completion during the defects liability period", () => {
    const markup = renderStatus(EContractStatus.DEFECTS_LIABILITY);
    expect(markup).toContain(">Complete<");
    expect(markup).not.toContain("Record practical completion");
    expect(markup).not.toContain(">Suspend<");
  });
});
