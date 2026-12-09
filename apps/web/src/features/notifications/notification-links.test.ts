import { describe, expect, it } from "vitest";
import { notificationHref } from "./notification-links";

const at = (entityType: string, entityId = "rec-1") =>
  notificationHref({ contractId: "c 1", entityType, entityId });

describe("notificationHref", () => {
  it("opens milestones and variations on their own page in the Project workspace", () => {
    expect(at("milestone", "m/1")).toBe(
      "/dashboards/contracts/c%201/workspaces/project/milestones/m%2F1",
    );
    expect(at("variation")).toBe(
      "/dashboards/contracts/c%201/workspaces/project/variations/rec-1",
    );
  });

  it("opens stage changes on the stages list", () => {
    expect(at("contract_stage")).toBe(
      "/dashboards/contracts/c%201/workspaces/project/stages",
    );
  });

  it("opens contract-wide notifications on the contract", () => {
    expect(at("contract")).toBe("/dashboards/contracts/c%201");
    expect(at("contract_role_assignment")).toBe("/dashboards/contracts/c%201");
  });
});
