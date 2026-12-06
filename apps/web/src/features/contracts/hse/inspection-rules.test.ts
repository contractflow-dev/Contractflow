import { describe, expect, it } from "vitest";
import {
  EClientContractRole,
  EContractorContractRole,
  EHseActionStatus,
  EHseInspectionResult,
  EHseInspectionRiskLevel,
  EHseInspectionStatus,
  EHseInspectionType,
  EHseOverallResult,
  EPartyType,
} from "@contractflow/contracts-schema";
import { incidentPermissions } from "./incident-rules";
import {
  externalInspectorName,
  formatScore,
  inspectionActionButtons,
  inspectionButtons,
  toCompletionRequest,
  toFindingRequest,
  toScheduleRequest,
} from "./inspection-rules";

const permissions = (roles: string[], partyType: EPartyType) =>
  incidentPermissions({
    roles,
    partyType,
    contractStatus: "active",
    archived: false,
  });

const clientManager = permissions(
  [EClientContractRole.HSE_MANAGER],
  EPartyType.AWARDING,
);
const contractorHse = permissions(
  [EContractorContractRole.HSE_OFFICER],
  EPartyType.AWARDED,
);
const siteSupervisor = permissions(
  [EContractorContractRole.CONTRACTOR_SITE_SUPERVISOR],
  EPartyType.AWARDED,
);

describe("inspection buttons", () => {
  const clientRun = (status: EHseInspectionStatus) => ({
    status,
    partyType: EPartyType.AWARDING,
  });

  it("lets only the side that runs it change it", () => {
    expect(clientManager.canRunInspections).toBe(true);
    expect(siteSupervisor.canRunInspections).toBe(false);
    expect(
      inspectionButtons(clientRun(EHseInspectionStatus.PENDING), clientManager),
    ).toMatchObject({ own: true, start: true, record: false, cancel: true });
    expect(
      inspectionButtons(
        clientRun(EHseInspectionStatus.IN_PROGRESS),
        clientManager,
      ),
    ).toMatchObject({ record: true, complete: true, raise: true });
    expect(
      inspectionButtons(
        clientRun(EHseInspectionStatus.IN_PROGRESS),
        contractorHse,
      ),
    ).toMatchObject({ own: false, record: false, complete: false });
    expect(
      inspectionButtons(
        clientRun(EHseInspectionStatus.COMPLETED),
        clientManager,
      ),
    ).toMatchObject({ edit: false, cancel: false, raise: true });
  });

  it("gives the contractor the work and the client's HSE Manager the check", () => {
    const completed = clientRun(EHseInspectionStatus.COMPLETED);
    expect(
      inspectionActionButtons(
        { status: EHseActionStatus.OPEN },
        completed,
        contractorHse,
      ),
    ).toEqual({ complete: true, cancel: false, verify: false });
    expect(
      inspectionActionButtons(
        { status: EHseActionStatus.OPEN },
        completed,
        clientManager,
      ),
    ).toEqual({ complete: false, cancel: true, verify: false });
    expect(
      inspectionActionButtons(
        { status: EHseActionStatus.COMPLETED },
        completed,
        clientManager,
      ).verify,
    ).toBe(true);
  });
});

describe("inspection forms", () => {
  it("schedules with a named outside inspector", () => {
    const values = {
      contractSiteId: "site-1",
      inspectionType: EHseInspectionType.SAFETY,
      scheduledDate: "2027-01-12",
      external: true,
      externalInspectorFirstName: " Ngozi ",
      externalInspectorLastName: "",
      externalInspectorOrganization: "SafeWorks",
    };
    expect(toScheduleRequest(values).errors).toEqual({
      externalInspectorLastName: "Enter their last name.",
    });
    expect(
      toScheduleRequest({ ...values, externalInspectorLastName: "Eze" })
        .request,
    ).toMatchObject({
      externalInspectorFirstName: "Ngozi",
      externalInspectorOrganization: "SafeWorks",
    });
    expect(
      toScheduleRequest({ ...values, external: false }).request,
    ).toMatchObject({
      externalInspectorFirstName: null,
      externalInspectorOrganization: null,
    });
  });

  it("needs what was checked and found", () => {
    const finding = {
      category: "",
      description: "",
      result: EHseInspectionResult.NON_COMPLIANT,
      riskLevel: EHseInspectionRiskLevel.HIGH,
      recommendation: " ",
    };
    expect(Object.keys(toFindingRequest(finding).errors ?? {})).toEqual([
      "category",
      "description",
    ]);
    expect(
      toFindingRequest({ ...finding, category: "PPE", description: "None" })
        .request,
    ).toMatchObject({ category: "PPE", recommendation: null });
  });

  it("turns a percentage into basis points and refuses the future", () => {
    const now = new Date("2027-01-10T12:00:00Z");
    const values = {
      conductedAt: "2027-01-10T09:30",
      overallResult: EHseOverallResult.FAIL,
      score: "72.5",
      summary: "Guard rails missing.",
    };
    expect(toCompletionRequest(values, now).request?.scoreBps).toBe(7250);
    expect(
      toCompletionRequest({ ...values, score: "120" }, now).errors,
    ).toHaveProperty("score");
    expect(
      toCompletionRequest({ ...values, conductedAt: "2027-02-01T09:00" }, now)
        .errors,
    ).toHaveProperty("conductedAt");
  });

  it("formats scores and outside inspectors", () => {
    expect(formatScore(7250)).toBe("72.5%");
    expect(formatScore(null)).toBeNull();
    expect(
      externalInspectorName({
        externalInspectorFirstName: "Ngozi",
        externalInspectorLastName: "Eze",
        externalInspectorOrganization: "SafeWorks",
      }),
    ).toBe("Ngozi Eze, SafeWorks");
  });
});
