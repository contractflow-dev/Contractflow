import { describe, expect, it } from "vitest";
import type { NotificationItem } from "@contractflow/contracts-schema";
import { notificationHref } from "./notification-links";

const at = (
  entityType: string,
  entityId = "rec-1",
  extra: Partial<Pick<NotificationItem, "action" | "workspace">> = {},
) =>
  notificationHref({
    contractId: "c 1",
    action: "milestone.submitted",
    workspace: null,
    entityType,
    entityId,
    ...extra,
  });

const workspace = "/dashboards/contracts/c%201/workspaces";

describe("notificationHref", () => {
  it("opens milestones and variations on their own page in the Project workspace", () => {
    expect(at("milestone", "m/1")).toBe(
      `${workspace}/project/milestones/m%2F1`,
    );
    expect(at("contract_variation")).toBe(
      `${workspace}/project/variations/rec-1`,
    );
  });

  it("sends a second approval to the administrators' approval page", () => {
    expect(
      at("contract_variation", "v-1", {
        action: "variation.second_approval_requested",
      }),
    ).toBe("/dashboards/contracts/c%201/variation-approvals/v-1");
  });

  it("opens stage changes on the stages list", () => {
    expect(at("contract_stage")).toBe(`${workspace}/project/stages`);
  });

  it("opens invoices on their page and payments on the payments list", () => {
    expect(at("invoice", "i-1")).toBe(`${workspace}/finance/invoices/i-1`);
    expect(at("payment", "p-1")).toBe(`${workspace}/finance/payments`);
  });

  it("opens HSE records in the workspace the reader can enter", () => {
    expect(at("incident", "n-1", { workspace: "hse" })).toBe(
      `${workspace}/hse/incidents/n-1`,
    );
    expect(at("incident", "n-1", { workspace: "project" })).toBe(
      `${workspace}/project/incidents/n-1`,
    );
    expect(at("hse_corrective_action", "a-1", { workspace: "hse" })).toBe(
      `${workspace}/hse/corrective-actions`,
    );
    expect(at("hse_corrective_action", "a-1", { workspace: "project" })).toBe(
      `${workspace}/project/incidents`,
    );
    expect(at("hse_inspection", "s-1", { workspace: "hse" })).toBe(
      `${workspace}/hse/inspections/s-1`,
    );
  });

  it("opens contract-wide notifications on the contract", () => {
    expect(at("contract")).toBe("/dashboards/contracts/c%201");
    expect(at("contract_role_assignment")).toBe("/dashboards/contracts/c%201");
  });
});
