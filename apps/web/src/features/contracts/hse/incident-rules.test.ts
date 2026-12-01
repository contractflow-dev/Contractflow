import { describe, expect, it } from "vitest";
import {
  EClientContractRole,
  EContractStatus,
  EContractorContractRole,
  EHseActionStatus,
  EHseIncidentStatus,
  EHseIncidentType,
  EHseSeverity,
  EPartyType,
} from "@contractflow/contracts-schema";
import { toReportRequest } from "./hse-incidents";
import { toInvestigationRequest } from "./incident-forms";
import {
  correctiveActionButtons,
  incidentActions,
  incidentNextStep,
  incidentPermissions,
} from "./incident-rules";

const permissions = (
  roles: string[],
  partyType: EPartyType,
  contractStatus = EContractStatus.ACTIVE,
) => incidentPermissions({ roles, partyType, contractStatus, archived: false });

const contractorHse = permissions(
  [EContractorContractRole.HSE_OFFICER],
  EPartyType.AWARDED,
);
const clientManager = permissions(
  [EClientContractRole.HSE_MANAGER],
  EPartyType.AWARDING,
);
const clientOfficer = permissions(
  [EClientContractRole.HSE_OFFICER],
  EPartyType.AWARDING,
);
const siteSupervisor = permissions(
  [EContractorContractRole.CONTRACTOR_SITE_SUPERVISOR],
  EPartyType.AWARDED,
);

describe("incident permissions", () => {
  it("gives each role its part", () => {
    expect(contractorHse).toMatchObject({
      isHse: true,
      canReport: true,
      canInvestigate: true,
      canClose: false,
    });
    expect(clientManager).toMatchObject({
      canInvestigate: false,
      canClose: true,
    });
    expect(clientOfficer).toMatchObject({ canReport: true, canClose: false });
    expect(siteSupervisor).toMatchObject({
      isHse: false,
      canReport: true,
      canInvestigate: false,
    });
    expect(
      permissions([EClientContractRole.FINANCE_OFFICER], EPartyType.AWARDING)
        .canReport,
    ).toBe(false);
  });

  it("still records incidents on a suspended contract, not a completed one", () => {
    expect(
      permissions(
        [EContractorContractRole.HSE_OFFICER],
        EPartyType.AWARDED,
        EContractStatus.SUSPENDED,
      ).canReport,
    ).toBe(true);
    const completed = permissions(
      [EContractorContractRole.HSE_OFFICER],
      EPartyType.AWARDED,
      EContractStatus.COMPLETED,
    );
    expect(completed.canReport).toBe(false);
    expect(completed.statusNotice).toMatch(/completed/);
  });

  it("offers each step to the right side", () => {
    const reported = { status: EHseIncidentStatus.REPORTED };
    expect(incidentActions(reported, contractorHse).investigate).toBe(true);
    expect(incidentActions(reported, clientManager).investigate).toBe(false);
    const waiting = { status: EHseIncidentStatus.AWAITING_CLOSURE };
    expect(incidentActions(waiting, clientManager).decide).toBe(true);
    expect(incidentActions(waiting, contractorHse).submit).toBe(false);

    const investigating = { status: EHseIncidentStatus.UNDER_INVESTIGATION };
    expect(
      correctiveActionButtons(
        { status: EHseActionStatus.OPEN },
        investigating,
        contractorHse,
      ),
    ).toMatchObject({ complete: true, cancel: true, verify: false });
    expect(
      correctiveActionButtons(
        { status: EHseActionStatus.COMPLETED },
        waiting,
        clientManager,
      ).verify,
    ).toBe(true);
  });

  it("says who acts next, flagging a missing authority report", () => {
    const sides = { contractor: "contractor", client: "client" };
    expect(
      incidentNextStep(
        {
          status: EHseIncidentStatus.AWAITING_CLOSURE,
          isNotifiable: true,
          authorityNotifiedAt: null,
        },
        sides,
      ),
    ).toMatch(/authority/);
  });
});

describe("incident forms", () => {
  const now = new Date("2027-01-10T12:00:00Z");
  const report = {
    contractSiteId: "site-1",
    incidentType: EHseIncidentType.NEAR_MISS,
    severity: EHseSeverity.MINOR,
    occurredAt: "2027-01-10T09:30",
    locationDetail: " Gate 2 ",
    description: "Reversing truck nearly hit a worker.",
    immediateActionTaken: "",
    isNotifiable: false,
  };

  it("builds a report", () => {
    const built = toReportRequest(report, now);
    expect(built.request).toMatchObject({
      contractSiteId: "site-1",
      locationDetail: "Gate 2",
      incidentType: EHseIncidentType.NEAR_MISS,
    });
    expect(built.request?.occurredAt).toMatch(/^2027-01-10T/);
  });

  it("refuses a report without a site, place or description", () => {
    expect(
      toReportRequest(
        { ...report, contractSiteId: "", locationDetail: "", description: "" },
        now,
      ).errors,
    ).toEqual({
      contractSiteId: "Choose the site.",
      locationDetail: "Say where on the site.",
      description: "Describe what happened.",
    });
  });

  it("needs both the time and the authority for a notification", () => {
    const values = {
      incidentType: EHseIncidentType.ACCIDENT,
      severity: EHseSeverity.MAJOR,
      locationDetail: "Steps",
      description: "Slip",
      rootCause: "",
      investigationSummary: "",
      lostTimeDays: "2",
      estimatedCost: "1,500.00",
      isNotifiable: true,
      authorityNotifiedAt: "2027-01-10T10:00",
      authorityName: "",
      authorityReference: "",
    };
    expect(toInvestigationRequest(values, "NGN").errors).toHaveProperty(
      "authorityName",
    );
    const built = toInvestigationRequest(
      { ...values, authorityName: "Inspectorate" },
      "NGN",
    );
    expect(built.request).toMatchObject({
      lostTimeDays: 2,
      estimatedCostMinor: "150000",
      authorityName: "Inspectorate",
    });
  });
});
