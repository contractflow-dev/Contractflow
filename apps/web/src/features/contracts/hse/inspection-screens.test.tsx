// @vitest-environment jsdom
import { pickDate } from "@/components/forms/pick-date.test-helper";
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
  EClientContractRole,
  EContractorContractRole,
  EHseActionStatus,
  EHseCorrectiveActionPriority,
  EHseInspectionResult,
  EHseInspectionRiskLevel,
  EHseInspectionStatus,
  EHseInspectionType,
  EPartyType,
} from "@contractflow/contracts-schema";
import type { HseInspectionDetail } from "@/services/inspectionsApi";
import { contract, loaded, mutation, page } from "../project/project-fixtures";
import { HseInspections } from "./hse-inspections";
import { incidentPermissions, type IncidentContext } from "./incident-rules";
import { InspectionDetail } from "./inspection-detail";

vi.setConfig({ testTimeout: 20_000 });

const mocks = vi.hoisted(() => ({
  inspection: vi.fn(),
  inspections: vi.fn(),
  schedule: vi.fn(),
  act: vi.fn(),
  actOnAction: vi.fn(),
  saveFinding: vi.fn(),
  push: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock("@/services/inspectionsApi", () => ({
  useGetInspectionQuery: mocks.inspection,
  useGetInspectionsQuery: mocks.inspections,
  useScheduleInspectionMutation: () => mutation(mocks.schedule),
  useUpdateInspectionMutation: () => mutation(vi.fn()),
  useActOnInspectionMutation: () => mutation(mocks.act),
  useCompleteInspectionMutation: () => mutation(vi.fn()),
  useSaveFindingMutation: () => mutation(mocks.saveFinding),
  useRemoveFindingMutation: () => mutation(vi.fn()),
  useRaiseFindingActionMutation: () => mutation(vi.fn()),
  useActOnInspectionActionMutation: () => mutation(mocks.actOnAction),
}));
vi.mock("@/services/incidentsApi", () => ({
  useGetHseSitesQuery: () => loaded([{ id: "site-1", name: "Pump station" }]),
  useGetHseAssigneesQuery: () =>
    loaded([{ companyUserId: "member-1", name: "Ada Obi" }]),
}));
vi.mock("@/hooks/use-user-time-zone", () => ({ useUserTimeZone: () => "UTC" }));
vi.mock("@/lib/notify", () => ({
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
}));

const ID = "01J000000000000000000INS01";

function context(who: "client-manager" | "contractor-hse"): IncidentContext {
  const client = who === "client-manager";
  return {
    companyId: "company-1",
    contractId: "contract-1",
    contract: { ...contract },
    workspace: "hse",
    permissions: incidentPermissions({
      roles: client
        ? [EClientContractRole.HSE_MANAGER]
        : [EContractorContractRole.HSE_OFFICER],
      partyType: client ? EPartyType.AWARDING : EPartyType.AWARDED,
      contractStatus: contract.status,
      archived: false,
    }),
  };
}

function inspection(
  overrides: Partial<HseInspectionDetail> = {},
): HseInspectionDetail {
  return {
    id: ID,
    contractId: "contract-1",
    contractSiteId: "site-1",
    siteName: "Pump station",
    referenceNumber: "INS-001",
    sequence: 1,
    contractPartyId: "party-client",
    partyType: EPartyType.AWARDING,
    inspectorCompanyUserId: "member-client",
    inspectorName: "Bola Ade",
    inspectionType: EHseInspectionType.SAFETY,
    status: EHseInspectionStatus.IN_PROGRESS,
    scheduledDate: "2027-01-10",
    startedAt: "2027-01-10T08:00:00.000Z",
    conductedAt: null,
    externalInspectorFirstName: "Ngozi",
    externalInspectorLastName: "Eze",
    externalInspectorOrganization: "SafeWorks",
    overallResult: null,
    scoreBps: null,
    summary: null,
    completedAt: null,
    completedById: null,
    cancelledAt: null,
    cancellationReason: null,
    findingCount: 1,
    nonCompliantCount: 1,
    openActionCount: 0,
    createdAt: "2027-01-09T10:00:00.000Z",
    updatedAt: "2027-01-10T08:00:00.000Z",
    findings: [
      {
        id: "f1",
        itemNumber: 1,
        category: "Scaffolding",
        description: "Guard rail missing on the second lift.",
        result: EHseInspectionResult.NON_COMPLIANT,
        riskLevel: EHseInspectionRiskLevel.HIGH,
        recommendation: "Fit guard rails.",
        actions: [],
      },
    ],
    ...overrides,
  };
}

const openAction = {
  id: "a1",
  contractId: "contract-1",
  hseIncidentId: null,
  incidentReference: null,
  hseInspectionFindingId: "f1",
  hseInspectionId: ID,
  inspectionReference: "INS-001",
  assignedToCompanyUserId: "member-1",
  assigneeName: "Ada Obi",
  description: "Fit guard rails.",
  priority: EHseCorrectiveActionPriority.HIGH,
  status: EHseActionStatus.OPEN,
  dueDate: "2027-01-20",
  isOverdue: false,
  createdById: "member-client",
  completedAt: null,
  completionNote: null,
  verifiedAt: null,
  verifiedById: null,
  returnReason: null,
  cancelledAt: null,
  cancellationReason: null,
  createdAt: "2027-01-10T09:00:00.000Z",
  updatedAt: "2027-01-10T09:00:00.000Z",
};

beforeEach(() => {
  for (const mock of [mocks.schedule, mocks.act, mocks.actOnAction])
    mock.mockReset().mockResolvedValue({ data: inspection() });
  mocks.saveFinding.mockReset().mockResolvedValue({ data: inspection() });
  mocks.inspections.mockReturnValue(loaded(page([inspection()])));
});
afterEach(cleanup);

describe("InspectionDetail", () => {
  it("shows the side that runs it its steps and the missing action", async () => {
    mocks.inspection.mockReturnValue(loaded(inspection()));
    const user = userEvent.setup({ delay: null });
    render(
      <InspectionDetail
        incidents={context("client-manager")}
        inspectionId={ID}
      />,
    );
    expect(
      screen.getByRole("heading", { name: "INS-001 · Safety" }),
    ).toBeTruthy();
    expect(
      screen.getByText(/carried out by Ngozi Eze, SafeWorks/),
    ).toBeTruthy();
    expect(screen.getByText(/before completing: item 1/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Raise action" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Complete inspection" }),
    ).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Record a finding" }));
    const form = screen.getByRole("form", {
      name: "Record a finding on INS-001",
    });
    await user.type(within(form).getByLabelText(/What was checked/), "PPE");
    await user.type(
      within(form).getByLabelText(/What was found/),
      "Hard hats worn.",
    );
    await user.click(
      within(form).getByRole("button", { name: "Record finding" }),
    );
    await waitFor(() =>
      expect(mocks.saveFinding).toHaveBeenCalledWith({
        companyId: "company-1",
        contractId: "contract-1",
        inspectionId: ID,
        findingId: undefined,
        body: {
          category: "PPE",
          description: "Hard hats worn.",
          result: EHseInspectionResult.COMPLIANT,
          riskLevel: EHseInspectionRiskLevel.LOW,
          recommendation: null,
        },
      }),
    );
  });

  it("lets the contractor read a completed inspection and do its action", async () => {
    mocks.inspection.mockReturnValue(
      loaded(
        inspection({
          status: EHseInspectionStatus.COMPLETED,
          findings: [{ ...inspection().findings[0], actions: [openAction] }],
        }),
      ),
    );
    const user = userEvent.setup({ delay: null });
    render(
      <InspectionDetail
        incidents={context("contractor-hse")}
        inspectionId={ID}
      />,
    );
    expect(screen.queryByRole("button", { name: "Raise action" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel action" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Mark done" }));
    const dialog = screen.getByRole("alertdialog");
    await user.type(
      within(dialog).getByLabelText(/What was done/),
      "Rails fitted.",
    );
    await user.click(within(dialog).getByRole("button", { name: "Mark done" }));
    await waitFor(() =>
      expect(mocks.actOnAction).toHaveBeenCalledWith({
        companyId: "company-1",
        contractId: "contract-1",
        inspectionId: ID,
        actionId: "a1",
        step: "complete",
        text: "Rails fitted.",
      }),
    );
  });
});

describe("HseInspections", () => {
  it("lists inspections and schedules one", async () => {
    const user = userEvent.setup({ delay: null });
    render(<HseInspections incidents={context("client-manager")} />);
    expect(screen.getByRole("link", { name: "INS-001 · Safety" })).toBeTruthy();
    await user.click(
      screen.getByRole("button", { name: "Schedule an inspection" }),
    );
    const form = screen.getByRole("form", { name: "Schedule an inspection" });
    await pickDate(within(form).getByLabelText(/Scheduled for/), "2027-02-01");
    await user.click(
      within(form).getByRole("button", { name: "Schedule inspection" }),
    );
    await waitFor(() => expect(mocks.schedule).toHaveBeenCalled());
    expect(mocks.schedule.mock.calls[0][0].body).toMatchObject({
      contractSiteId: "site-1",
      scheduledDate: "2027-02-01",
      externalInspectorFirstName: null,
    });
    await waitFor(() =>
      expect(mocks.push).toHaveBeenCalledWith(
        `/dashboards/contracts/contract-1/workspaces/hse/inspections/${ID}`,
      ),
    );
  });
});
