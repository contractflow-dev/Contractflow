import { describe, expect, it, vi } from "vitest";
import { EContractVariationCategory } from "@contractflow/contracts-schema";

// The form module's hooks aren't used by `toVariationRequest`.
vi.mock("@/services/variationsApi", () => ({}));
vi.mock("@/services/deliveryApi", () => ({}));
vi.mock("@/services/documentsApi", () => ({}));
vi.mock("./milestone-submission-form", () => ({
  EvidenceUpload: () => null,
  isEligibleEvidence: () => true,
}));

const { toVariationRequest } = await import("./variation-form");

const base = {
  title: "Additional drainage",
  description: "Drainage along the access road.",
  justification: "Standing water.",
  category: EContractVariationCategory.COMBINED,
  amountDirection: "increase" as const,
  amount: "30,000,000",
  daysDirection: "extension" as const,
  days: "30",
  scopeImpact: "",
  scheduleImpact: "",
  stageIds: ["stage-1"],
  milestoneIds: [],
  evidence: { "doc-1": "Survey" },
  supersedesVariationId: "",
};

describe("toVariationRequest", () => {
  it("sends the amount in minor units and days as signed numbers", () => {
    expect(toVariationRequest(base, "NGN").request).toMatchObject({
      amountDeltaMinor: "3000000000",
      timeAdjustmentDays: 30,
      affectedStageIds: ["stage-1"],
      evidence: [{ documentId: "doc-1", caption: "Survey" }],
      supersedesVariationId: null,
    });
  });

  it("turns a decrease and a reduction into negative values", () => {
    const { request } = toVariationRequest(
      {
        ...base,
        amountDirection: "decrease",
        daysDirection: "reduction",
        days: "10",
      },
      "NGN",
    );
    expect(request).toMatchObject({
      amountDeltaMinor: "-3000000000",
      timeAdjustmentDays: -10,
    });
  });

  it("sends nothing the category doesn't change", () => {
    const { request } = toVariationRequest(
      { ...base, category: EContractVariationCategory.SCOPE },
      "NGN",
    );
    expect(request).toMatchObject({
      amountDeltaMinor: "0",
      timeAdjustmentDays: 0,
    });
  });

  it("asks for what the category needs", () => {
    expect(
      toVariationRequest(
        { ...base, category: EContractVariationCategory.COST, amount: "" },
        "NGN",
      ).errors,
    ).toHaveProperty("amount");
    expect(
      toVariationRequest(
        { ...base, category: EContractVariationCategory.TIME, days: "" },
        "NGN",
      ).errors,
    ).toHaveProperty("days");
    expect(
      toVariationRequest({ ...base, amount: "", days: "" }, "NGN").errors
        ?.amount,
    ).toMatch(/value, the end date or both/);
  });

  it("refuses text where a number belongs, and too many days", () => {
    expect(
      toVariationRequest({ ...base, amount: "lots" }, "NGN").errors,
    ).toHaveProperty("amount");
    expect(
      toVariationRequest({ ...base, days: "3651" }, "NGN").errors,
    ).toHaveProperty("days");
    expect(
      toVariationRequest({ ...base, days: "2.5" }, "NGN").errors,
    ).toHaveProperty("days");
  });

  it("requires a title, description and justification", () => {
    const { errors } = toVariationRequest(
      { ...base, title: " ", description: "", justification: "" },
      "NGN",
    );
    expect(Object.keys(errors ?? {}).sort()).toEqual([
      "description",
      "justification",
      "title",
    ]);
  });
});
