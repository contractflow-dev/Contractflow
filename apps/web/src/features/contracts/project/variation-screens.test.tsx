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
  EContractVariationCategory,
  EContractVariationStatus,
  EVariationApprovalStep,
  EVariationDecision,
} from "@contractflow/contracts-schema";
import type { ContractVariationDetail } from "@/services/variationsApi";
import {
  loaded,
  mutation,
  noPermissions,
  page,
  plannerPermissions,
  projectContext,
  stage,
  submitterPermissions,
} from "./project-fixtures";
import { VariationDetail } from "./variation-detail";
import { VariationApprovals } from "../components/variation-approvals";

vi.setConfig({ testTimeout: 20_000 });

const mocks = vi.hoisted(() => ({
  variation: vi.fn(),
  act: vi.fn(),
  decideSecond: vi.fn(),
}));

vi.mock("@/services/variationsApi", () => ({
  useGetContractVariationQuery: mocks.variation,
  useGetContractVariationHistoryQuery: () => loaded([]),
  useActOnContractVariationMutation: () => mutation(mocks.act),
  useCreateContractVariationMutation: () => mutation(vi.fn()),
  useUpdateContractVariationMutation: () => mutation(vi.fn()),
  useGetContractVariationsQuery: () => loaded(page([])),
  useGetVariationApprovalQuery: mocks.variation,
  useGetVariationApprovalHistoryQuery: () => loaded([]),
  useGetVariationApprovalsQuery: () => loaded(page([])),
  useDecideVariationApprovalMutation: () => mutation(mocks.decideSecond),
  useCreateVariationApprovalDownloadUrlMutation: () => mutation(vi.fn()),
}));
vi.mock("@/services/deliveryApi", () => ({
  useGetContractStagesQuery: () => loaded(page([stage])),
  useGetMilestonesQuery: () => loaded(page([])),
}));
vi.mock("@/services/documentsApi", () => ({
  useCreateDocumentDownloadUrlMutation: () => mutation(vi.fn()),
  useGetContractDocumentsQuery: () => loaded(page([])),
}));
vi.mock("@/services/contractApi", () => ({
  useGetContractByIdQuery: () =>
    loaded({ contract: { referenceNumber: "CTR-001", title: "Streetlights" } }),
}));
vi.mock("@/hooks/use-user-time-zone", () => ({ useUserTimeZone: () => "UTC" }));
vi.mock("@/lib/notify", () => ({
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
}));
vi.mock("./milestone-submission-form", () => ({
  EvidenceUpload: () => null,
  isEligibleEvidence: () => true,
}));

function detail(
  overrides: Partial<ContractVariationDetail> = {},
): ContractVariationDetail {
  return {
    id: "01J000000000000000000VAR01",
    contractId: "contract-1",
    raisedByPartyId: "party-contractor",
    referenceNumber: "VAR-001",
    sequence: 1,
    title: "Additional drainage",
    description: "Drainage along the access road.",
    justification: "Standing water.",
    category: EContractVariationCategory.COMBINED,
    status: EContractVariationStatus.SUBMITTED,
    amountDeltaMinor: "3000000000",
    currencyCode: "NGN",
    timeAdjustmentDays: 30,
    scopeImpact: null,
    scheduleImpact: null,
    originalValueMinor: "45000000000",
    originalEndDate: "2027-11-30",
    supersedesVariationId: null,
    affectedStageIds: [stage.id],
    affectedMilestoneIds: [],
    requiresSecondApproval: false,
    createdById: "member-lead",
    submittedAt: "2027-01-10T09:00:00.000Z",
    submittedById: "member-lead",
    decidedAt: null,
    decidedById: null,
    decisionReason: null,
    createdAt: "2027-01-09T09:00:00.000Z",
    updatedAt: "2027-01-10T09:00:00.000Z",
    evidence: [
      {
        id: "01J000000000000000000EVD01",
        documentId: "doc-1",
        documentVersionId: "ver-1",
        caption: null,
        title: "Ground survey",
        fileName: "survey.pdf",
        versionNumber: 1,
      },
    ],
    approvals: [],
    threshold: {
      originalValueMinor: "45000000000",
      thresholdMinor: "4500000000",
      approvedExposureMinor: "0",
      pendingExposureMinor: "0",
      proposalExposureMinor: "3000000000",
      cumulativeExposureMinor: "3000000000",
      requiresSecondApproval: false,
      approvedVariationIds: [],
      pendingVariationIds: [],
      computedAt: "2027-01-10T09:00:00.000Z",
    },
    overlaps: [],
    supersedes: null,
    ...overrides,
  } as ContractVariationDetail;
}

beforeEach(() => {
  mocks.act.mockReset().mockResolvedValue({ data: detail() });
  mocks.decideSecond.mockReset().mockResolvedValue({ data: detail() });
});
afterEach(cleanup);

describe("VariationDetail", () => {
  it("shows the effect if approved, the stages named and the supporting document", () => {
    mocks.variation.mockReturnValue(loaded(detail()));
    render(
      <VariationDetail
        project={projectContext(plannerPermissions)}
        variationId="01J000000000000000000VAR01"
      />,
    );
    expect(
      screen.getByRole("heading", { name: "Additional drainage" }),
    ).toBeTruthy();
    expect(screen.getByText("+30 days")).toBeTruthy();
    expect(screen.getByText(`${stage.sequence}. ${stage.name}`)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Download Ground survey" }),
    ).toBeTruthy();
    expect(
      screen.getByText(/The Client Project Manager’s approval is final/),
    ).toBeTruthy();
  });

  it("lets the Client Project Manager approve, with a required reason", async () => {
    mocks.variation.mockReturnValue(loaded(detail()));
    const user = userEvent.setup({ delay: null });
    render(
      <VariationDetail
        project={projectContext(plannerPermissions)}
        variationId="01J000000000000000000VAR01"
      />,
    );
    expect(screen.getByRole("button", { name: "Start review" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Ask for more information" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Submit to the client" }),
    ).toBeNull();

    await user.click(screen.getByRole("button", { name: "Approve" }));
    const dialog = screen.getByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Approve" }));
    expect(within(dialog).getByText("This is required.")).toBeTruthy();
    expect(mocks.act).not.toHaveBeenCalled();

    await user.type(
      within(dialog).getByLabelText(/Reason for approval/),
      "Needed for drainage.",
    );
    await user.click(within(dialog).getByRole("button", { name: "Approve" }));
    await waitFor(() =>
      expect(mocks.act).toHaveBeenCalledWith({
        companyId: "company-1",
        contractId: "contract-1",
        variationId: "01J000000000000000000VAR01",
        step: "decision",
        body: {
          decision: EVariationDecision.APPROVED,
          reason: "Needed for drainage.",
        },
      }),
    );
  });

  it("lets the Contractor Project Lead submit a draft, never approve", () => {
    mocks.variation.mockReturnValue(
      loaded(
        detail({
          status: EContractVariationStatus.DRAFT,
          submittedAt: null,
          requiresSecondApproval: null,
          threshold: null,
        }),
      ),
    );
    render(
      <VariationDetail
        project={projectContext(submitterPermissions)}
        variationId="01J000000000000000000VAR01"
      />,
    );
    expect(
      screen.getByRole("button", { name: "Submit to the client" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit draft" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("says the manager's approval isn't final while the second approval is pending", () => {
    mocks.variation.mockReturnValue(
      loaded(
        detail({
          status: EContractVariationStatus.PENDING_SECOND_APPROVAL,
          requiresSecondApproval: true,
          approvals: [
            {
              id: "a1",
              step: EVariationApprovalStep.INITIAL,
              decision: EVariationDecision.APPROVED,
              decidedById: "member-pm",
              decidedAt: "2027-01-11T09:00:00.000Z",
              reason: "Justified.",
            },
          ],
        }),
      ),
    );
    render(
      <VariationDetail
        project={projectContext(plannerPermissions)}
        variationId="01J000000000000000000VAR01"
      />,
    );
    expect(
      screen.getByText(
        /a Company Administrator of the client company must also approve/,
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(
      screen.getByText("Company Administrator (second approval)"),
    ).toBeTruthy();
  });

  it("offers a reader no actions", () => {
    mocks.variation.mockReturnValue(loaded(detail()));
    render(
      <VariationDetail
        project={projectContext(noPermissions)}
        variationId="01J000000000000000000VAR01"
      />,
    );
    for (const name of ["Approve", "Reject", "Start review", "Withdraw"]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
  });
});

describe("VariationApprovals (second approver)", () => {
  it("shows the threshold and records a second approval with a reason", async () => {
    mocks.variation.mockReturnValue(
      loaded(
        detail({
          status: EContractVariationStatus.PENDING_SECOND_APPROVAL,
          requiresSecondApproval: true,
          amountDeltaMinor: "4500000000",
        }),
      ),
    );
    const user = userEvent.setup({ delay: null });
    render(
      <VariationApprovals
        companyId="company-1"
        contractId="contract-1"
        variationId="01J000000000000000000VAR01"
      />,
    );
    expect(screen.getByText(/against a threshold of/)).toBeTruthy();
    // Stages are counted: the administrator has no Project workspace.
    expect(screen.getByText("1 stage")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Approve" }));
    const dialog = screen.getByRole("alertdialog");
    await user.type(within(dialog).getByLabelText(/Reason/), "Board agreed.");
    await user.click(within(dialog).getByRole("button", { name: "Approve" }));
    await waitFor(() =>
      expect(mocks.decideSecond).toHaveBeenCalledWith({
        companyId: "company-1",
        contractId: "contract-1",
        variationId: "01J000000000000000000VAR01",
        body: {
          decision: EVariationDecision.APPROVED,
          reason: "Board agreed.",
        },
      }),
    );
  });

  it("offers no decision once the variation is decided", () => {
    mocks.variation.mockReturnValue(
      loaded(
        detail({
          status: EContractVariationStatus.APPROVED,
          requiresSecondApproval: true,
        }),
      ),
    );
    render(
      <VariationApprovals
        companyId="company-1"
        contractId="contract-1"
        variationId="01J000000000000000000VAR01"
      />,
    );
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });
});
