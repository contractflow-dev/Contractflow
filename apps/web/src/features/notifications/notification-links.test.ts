import { describe, expect, it } from "vitest";
import type { WorkflowNotification } from "@contractflow/contracts-schema";
import { invoiceHref } from "@/features/contracts/finance/finance-invoices";
import { incidentHref } from "@/features/contracts/hse/hse-incidents";
import { inspectionHref } from "@/features/contracts/hse/inspection-rules";
import { milestoneHref } from "@/features/contracts/project/project-milestones";
import { variationHref } from "@/features/contracts/project/project-variations";
import { variationApprovalsHref } from "@/features/contracts/components/variation-approvals";
import { contractWorkspaceHref } from "@/features/contracts/contract-workspaces";
import { notificationHref } from "./notification-links";

const href = (subject: WorkflowNotification["subject"], action = "x.y") =>
  notificationHref({ contractId: "c-1", action, subject });

describe("notificationHref", () => {
  it("opens each record where its workspace page shows it", () => {
    expect(href({ type: "milestone", id: "m-1" })).toBe(
      milestoneHref("c-1", "m-1"),
    );
    expect(href({ type: "variation", id: "v-1" })).toBe(
      variationHref("c-1", "v-1"),
    );
    expect(href({ type: "invoice", id: "i-1" })).toBe(
      invoiceHref("c-1", "i-1"),
    );
    expect(href({ type: "incident", id: "n-1", workspace: "project" })).toBe(
      incidentHref("c-1", "project", "n-1"),
    );
  });

  it("sends a second approval to the administrators’ approval page", () => {
    expect(
      href(
        { type: "variation", id: "v-1" },
        "variation.second_approval_requested",
      ),
    ).toBe(variationApprovalsHref("c-1", "v-1"));
  });

  it("shows a payment on its invoice", () => {
    expect(href({ type: "payment", id: "p-1", invoiceId: "i-1" })).toBe(
      invoiceHref("c-1", "i-1"),
    );
    expect(href({ type: "payment", id: "p-1", invoiceId: null })).toBe(
      contractWorkspaceHref("c-1", "finance", "payments"),
    );
  });

  it("shows a corrective action on its incident or inspection", () => {
    const action = {
      type: "corrective_action" as const,
      id: "a-1",
      incidentId: null,
      inspectionId: null,
      workspace: "hse" as const,
    };
    expect(href({ ...action, incidentId: "n-1", workspace: "project" })).toBe(
      incidentHref("c-1", "project", "n-1"),
    );
    expect(href({ ...action, inspectionId: "s-1" })).toBe(
      inspectionHref("c-1", "s-1"),
    );
    expect(href(action)).toBe(
      contractWorkspaceHref("c-1", "hse", "corrective-actions"),
    );
    // Site staff can't open inspections: the Project workspace instead.
    expect(href({ ...action, inspectionId: "s-1", workspace: "project" })).toBe(
      contractWorkspaceHref("c-1", "project"),
    );
  });

  it("opens the contract when there is no record", () => {
    expect(href(null)).toBe("/dashboards/contracts/c-1");
  });
});
