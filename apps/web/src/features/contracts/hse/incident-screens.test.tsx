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
  EClientContractRole,
  EContractorContractRole,
  EHseActionStatus,
  EHseCorrectiveActionPriority,
  EHseIncidentPersonInvolvement,
  EHseIncidentStatus,
  EHseIncidentType,
  EHseSeverity,
  EPartyType,
} from "@contractflow/contracts-schema";
import type { HseIncidentDetail } from "@/services/incidentsApi";
import { contract, loaded, mutation, page } from "../project/project-fixtures";
import { HseIncidents } from "./hse-incidents";
import { HseSummaryCard } from "./hse-overview";
import { IncidentDetail } from "./incident-detail";
import { incidentPermissions, type IncidentContext } from "./incident-rules";

vi.setConfig({ testTimeout: 20_000 });

const mocks = vi.hoisted(() => ({
  incident: vi.fn(),
  incidents: vi.fn(),
  actOnIncident: vi.fn(),
  actOnAction: vi.fn(),
  report: vi.fn(),
  push: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock("@/services/incidentsApi", () => ({
  useGetIncidentQuery: mocks.incident,
  useGetIncidentsQuery: mocks.incidents,
  useGetHseSummaryQuery: () =>
    loaded({
      openIncidents: 3,
      awaitingClosure: 1,
      notifiablePending: 1,
      openActions: 4,
      overdueActions: 2,
      lostTimeDays: 5,
    }),
  useGetHseSitesQuery: () => loaded([{ id: "site-1", name: "Pump station" }]),
  useGetHseAssigneesQuery: () =>
    loaded([{ companyUserId: "member-1", name: "Ada Obi" }]),
  useGetCorrectiveActionsQuery: () => loaded(page([])),
  useReportIncidentMutation: () => mutation(mocks.report),
  useUpdateIncidentMutation: () => mutation(vi.fn()),
  useSetIncidentPeopleMutation: () => mutation(vi.fn()),
  useActOnIncidentMutation: () => mutation(mocks.actOnIncident),
  useRaiseCorrectiveActionMutation: () => mutation(vi.fn()),
  useActOnCorrectiveActionMutation: () => mutation(mocks.actOnAction),
}));
vi.mock("@/hooks/use-user-time-zone", () => ({ useUserTimeZone: () => "UTC" }));
vi.mock("@/lib/notify", () => ({
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
}));

const ID = "01J000000000000000000INC01";

function context(
  who: "contractor-hse" | "client-manager" | "site",
): IncidentContext {
  const roles =
    who === "contractor-hse"
      ? [EContractorContractRole.HSE_OFFICER]
      : who === "client-manager"
        ? [EClientContractRole.HSE_MANAGER]
        : [EContractorContractRole.CONTRACTOR_SITE_SUPERVISOR];
  return {
    companyId: "company-1",
    contractId: "contract-1",
    contract: { ...contract, parentContractId: null },
    workspace: who === "site" ? "project" : "hse",
    permissions: incidentPermissions({
      roles,
      partyType:
        who === "client-manager" ? EPartyType.AWARDING : EPartyType.AWARDED,
      contractStatus: contract.status,
      archived: false,
    }),
  };
}

function incident(
  overrides: Partial<HseIncidentDetail> = {},
): HseIncidentDetail {
  return {
    id: ID,
    contractId: "contract-1",
    contractSiteId: "site-1",
    siteName: "Pump station",
    referenceNumber: "INC-001",
    sequence: 1,
    incidentType: EHseIncidentType.ACCIDENT,
    severity: EHseSeverity.MAJOR,
    status: EHseIncidentStatus.UNDER_INVESTIGATION,
    occurredAt: "2027-01-10T09:30:00.000Z",
    locationDetail: "East steps",
    description: "A worker slipped on wet steps.",
    immediateActionTaken: "First aid.",
    rootCause: "No anti-slip strips.",
    investigationSummary: "Strips fitted.",
    lostTimeDays: 2,
    estimatedCostMinor: null,
    currencyCode: ECurrencyCode.NGN,
    isNotifiable: false,
    authorityNotifiedAt: null,
    authorityName: null,
    authorityReference: null,
    reportedAt: "2027-01-10T10:00:00.000Z",
    reportedById: "member-site",
    reportedByPartyId: "party-contractor",
    investigationStartedAt: "2027-01-10T11:00:00.000Z",
    investigatedById: "member-hse",
    submittedForClosureAt: null,
    closedAt: null,
    closedById: null,
    closureNote: null,
    returnReason: null,
    openActionCount: 1,
    createdAt: "2027-01-10T10:00:00.000Z",
    updatedAt: "2027-01-10T11:00:00.000Z",
    people: [
      {
        id: "p1",
        firstName: "Musa",
        lastName: "Bello",
        involvement: EHseIncidentPersonInvolvement.INJURED_PERSON,
        employerName: null,
        jobTitle: null,
        injuryDescription: "Sprained wrist",
        bodyPartAffected: "Left wrist",
        treatmentGiven: null,
        statement: null,
      },
    ],
    actions: [
      {
        id: "a1",
        contractId: "contract-1",
        hseIncidentId: ID,
        incidentReference: "INC-001",
        hseInspectionFindingId: null,
        hseInspectionId: null,
        inspectionReference: null,
        assignedToCompanyUserId: "member-1",
        assigneeName: "Ada Obi",
        description: "Fit anti-slip strips.",
        priority: EHseCorrectiveActionPriority.HIGH,
        status: EHseActionStatus.OPEN,
        dueDate: "2027-01-20",
        isOverdue: false,
        createdById: "member-hse",
        completedAt: null,
        completionNote: null,
        verifiedAt: null,
        verifiedById: null,
        returnReason: null,
        cancelledAt: null,
        cancellationReason: null,
        createdAt: "2027-01-10T11:00:00.000Z",
        updatedAt: "2027-01-10T11:00:00.000Z",
      },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  mocks.actOnIncident.mockReset().mockResolvedValue({ data: incident() });
  mocks.actOnAction.mockReset().mockResolvedValue({ data: incident() });
  mocks.report.mockReset().mockResolvedValue({ data: incident() });
  mocks.incidents.mockReturnValue(loaded(page([incident()])));
});
afterEach(cleanup);

describe("IncidentDetail", () => {
  it("shows HSE roles the people involved and the contractor its steps", async () => {
    mocks.incident.mockReturnValue(loaded(incident()));
    const user = userEvent.setup({ delay: null });
    render(
      <IncidentDetail incidents={context("contractor-hse")} incidentId={ID} />,
    );
    expect(
      screen.getByRole("heading", { name: "INC-001 · Accident" }),
    ).toBeTruthy();
    expect(screen.getByText(/Sprained wrist/)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Submit for closure" }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Close incident" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Mark done" }));
    const dialog = screen.getByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Mark done" }));
    expect(within(dialog).getByText("This is required.")).toBeTruthy();
    await user.type(
      within(dialog).getByLabelText(/What was done/),
      "Strips fitted.",
    );
    await user.click(within(dialog).getByRole("button", { name: "Mark done" }));
    await waitFor(() =>
      expect(mocks.actOnAction).toHaveBeenCalledWith({
        companyId: "company-1",
        contractId: "contract-1",
        actionId: "a1",
        step: "complete",
        text: "Strips fitted.",
      }),
    );
  });

  it("lets the client's HSE Manager verify and close, with an optional note", async () => {
    mocks.incident.mockReturnValue(
      loaded(
        incident({
          status: EHseIncidentStatus.AWAITING_CLOSURE,
          actions: [
            {
              ...incident().actions[0],
              status: EHseActionStatus.COMPLETED,
              completionNote: "Done.",
            },
          ],
        }),
      ),
    );
    const user = userEvent.setup({ delay: null });
    render(
      <IncidentDetail incidents={context("client-manager")} incidentId={ID} />,
    );
    expect(screen.getByRole("button", { name: "Verify" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Close incident" }));
    const dialog = screen.getByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Close incident" }),
    );
    await waitFor(() =>
      expect(mocks.actOnIncident).toHaveBeenCalledWith({
        companyId: "company-1",
        contractId: "contract-1",
        incidentId: ID,
        step: "close",
        text: "",
      }),
    );
  });

  it("hides the people involved from site staff", () => {
    mocks.incident.mockReturnValue(loaded(incident({ people: null })));
    render(<IncidentDetail incidents={context("site")} incidentId={ID} />);
    expect(screen.queryByText(/Sprained wrist/)).toBeNull();
    expect(screen.getByText(/shown to HSE roles only/)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Submit for closure" }),
    ).toBeNull();
  });

  it("warns while a notifiable incident's report is missing", () => {
    mocks.incident.mockReturnValue(loaded(incident({ isNotifiable: true })));
    render(
      <IncidentDetail incidents={context("client-manager")} incidentId={ID} />,
    );
    expect(screen.getByText(/must be reported to an authority/)).toBeTruthy();
  });
});

describe("HseIncidents", () => {
  it("lets site staff report an incident", async () => {
    const user = userEvent.setup({ delay: null });
    render(<HseIncidents incidents={context("site")} />);
    expect(
      screen.getByRole("link", { name: "INC-001 · Accident" }),
    ).toBeTruthy();
    await user.click(
      screen.getByRole("button", { name: "Report an incident" }),
    );
    const form = screen.getByRole("form", { name: "Report an incident" });
    await user.type(within(form).getByLabelText(/Where on the site/), "Gate 2");
    await user.type(
      within(form).getByLabelText(/^What happened/),
      "Near miss with a truck.",
    );
    await user.click(
      within(form).getByRole("button", { name: "Report incident" }),
    );
    await waitFor(() => expect(mocks.report).toHaveBeenCalled());
    expect(mocks.report.mock.calls[0][0].body).toMatchObject({
      contractSiteId: "site-1",
      locationDetail: "Gate 2",
      description: "Near miss with a truck.",
    });
    await waitFor(() =>
      expect(mocks.push).toHaveBeenCalledWith(
        `/dashboards/contracts/contract-1/workspaces/project/incidents/${ID}`,
      ),
    );
  });
});

describe("HseSummaryCard", () => {
  it("shows the safety position", () => {
    render(<HseSummaryCard incidents={context("client-manager")} />);
    expect(screen.getByText("Open incidents")).toBeTruthy();
    expect(screen.getByText("5 days")).toBeTruthy();
  });
});
