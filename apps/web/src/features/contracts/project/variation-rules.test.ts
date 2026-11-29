import { describe, expect, it } from "vitest";
import {
  EContractStatus,
  EContractVariationCategory,
  EContractVariationStatus,
} from "@contractflow/contracts-schema";
import type { ContractVariation } from "@/services/variationsApi";
import {
  canRaiseVariation,
  categoryFields,
  formatDays,
  nextStep,
  variationActions,
} from "./variation-rules";

const S = EContractVariationStatus;
const LEAD = { isPlanner: false, isSubmitter: true };
const MANAGER = { isPlanner: true, isSubmitter: false };
const READER = { isPlanner: false, isSubmitter: false };

const variation = (
  status: EContractVariationStatus,
  requiresSecondApproval: boolean | null = false,
) => ({ status, requiresSecondApproval }) as ContractVariation;

describe("variation actions", () => {
  it("lets the Contractor Project Lead edit and submit a draft", () => {
    const can = variationActions(
      variation(S.DRAFT, null),
      LEAD,
      EContractStatus.ACTIVE,
    );
    expect(can).toMatchObject({
      edit: true,
      submit: true,
      withdraw: true,
      decide: false,
    });
  });

  it("lets the lead change and answer only when the client asked", () => {
    expect(
      variationActions(
        variation(S.MORE_INFORMATION_REQUIRED),
        LEAD,
        EContractStatus.ACTIVE,
      ),
    ).toMatchObject({
      edit: true,
      resubmit: true,
      submit: false,
    });
    expect(
      variationActions(variation(S.UNDER_REVIEW), LEAD, EContractStatus.ACTIVE),
    ).toMatchObject({
      edit: false,
      resubmit: false,
      withdraw: true,
    });
  });

  it("lets the Client Project Manager review and decide submitted variations", () => {
    for (const status of [S.SUBMITTED, S.UNDER_REVIEW, S.RESUBMITTED]) {
      const can = variationActions(
        variation(status),
        MANAGER,
        EContractStatus.ACTIVE,
      );
      expect(can.decide).toBe(true);
      expect(can.requestInformation).toBe(true);
      expect(can.edit).toBe(false);
    }
    expect(
      variationActions(variation(S.SUBMITTED), MANAGER, EContractStatus.ACTIVE)
        .startReview,
    ).toBe(true);
    expect(
      variationActions(
        variation(S.UNDER_REVIEW),
        MANAGER,
        EContractStatus.ACTIVE,
      ).startReview,
    ).toBe(false);
  });

  it("offers the manager nothing once the second approval is pending", () => {
    const can = variationActions(
      variation(S.PENDING_SECOND_APPROVAL, true),
      MANAGER,
      EContractStatus.ACTIVE,
    );
    expect(Object.values(can).some(Boolean)).toBe(false);
  });

  it("offers nothing on a final variation, nor to a reader", () => {
    for (const status of [S.APPROVED, S.REJECTED, S.WITHDRAWN]) {
      expect(
        Object.values(
          variationActions(variation(status), LEAD, EContractStatus.ACTIVE),
        ).some(Boolean),
      ).toBe(false);
    }
    expect(
      Object.values(
        variationActions(
          variation(S.SUBMITTED),
          READER,
          EContractStatus.ACTIVE,
        ),
      ).some(Boolean),
    ).toBe(false);
  });

  it("needs an active contract to raise, change or decide", () => {
    expect(canRaiseVariation(LEAD, EContractStatus.ACTIVE)).toBe(true);
    expect(canRaiseVariation(LEAD, EContractStatus.DRAFT)).toBe(false);
    expect(canRaiseVariation(MANAGER, EContractStatus.ACTIVE)).toBe(false);
    expect(
      variationActions(
        variation(S.SUBMITTED),
        MANAGER,
        EContractStatus.SUSPENDED,
      ).decide,
    ).toBe(false);
    // Withdrawing stays possible while the contract is paused.
    expect(
      variationActions(variation(S.SUBMITTED), LEAD, EContractStatus.SUSPENDED)
        .withdraw,
    ).toBe(true);
  });
});

describe("variation wording", () => {
  it("asks only for what the category changes", () => {
    expect(categoryFields(EContractVariationCategory.SCOPE)).toEqual({
      amount: false,
      days: false,
    });
    expect(categoryFields(EContractVariationCategory.COST)).toEqual({
      amount: true,
      days: false,
    });
    expect(categoryFields(EContractVariationCategory.TIME)).toEqual({
      amount: false,
      days: true,
    });
    expect(categoryFields(EContractVariationCategory.COMBINED)).toEqual({
      amount: true,
      days: true,
    });
  });

  it("writes days with their sign", () => {
    expect(formatDays(30)).toBe("+30 days");
    expect(formatDays(-1)).toBe("−1 day");
    expect(formatDays(0)).toBe("No change");
  });

  it("says who acts next, including the second approval", () => {
    expect(nextStep(variation(S.SUBMITTED, true))).toBe(
      "Client review, then second approval",
    );
    expect(nextStep(variation(S.PENDING_SECOND_APPROVAL, true))).toBe(
      "Company Administrator’s second approval",
    );
    expect(nextStep(variation(S.MORE_INFORMATION_REQUIRED))).toBe(
      "Contractor to answer",
    );
    expect(nextStep(variation(S.APPROVED))).toBe("Decided");
  });
});
