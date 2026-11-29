import { describe, expect, it } from 'vitest';
import {
  EContractVariationCategory,
  EContractVariationStatus,
} from '@contractflow/contracts-schema';
import {
  addCalendarDays,
  assertCategoryMatches,
  assertVariationEditable,
  assertVariationTransition,
  calculateThreshold,
  currentContractValue,
  isVariationEditable,
  requireReason,
  revisedEndDate,
  variationReference,
} from './variation-workflow.rules';

const S = EContractVariationStatus;
const C = EContractVariationCategory;
const now = new Date('2027-01-10T09:00:00.000Z');
const ORIGINAL = '450000000'; // ₦4,500,000.00 in kobo; 10% is 45,000,000.

function threshold(
  proposal: string,
  approved: string[] = [],
  pending: string[] = [],
) {
  return calculateThreshold({
    originalValueMinor: ORIGINAL,
    proposal: { id: 'this', amountDeltaMinor: proposal },
    approved: approved.map((amountDeltaMinor, i) => ({
      id: `a${i}`,
      amountDeltaMinor,
    })),
    pending: pending.map((amountDeltaMinor, i) => ({
      id: `p${i}`,
      amountDeltaMinor,
    })),
    now,
    calculatedOn: 'submission',
  });
}

describe('second-approval threshold (D-03)', () => {
  it('is not needed below 10% of the original value', () => {
    const result = threshold('44999999');
    expect(result.requiresSecondApproval).toBe(false);
    expect(result.thresholdMinor).toBe('45000000');
  });

  it('is needed at exactly 10%', () => {
    expect(threshold('45000000').requiresSecondApproval).toBe(true);
  });

  it('is needed above 10%', () => {
    expect(threshold('90000000').requiresSecondApproval).toBe(true);
  });

  it('adds up smaller approved variations, so a change can’t be split to avoid it', () => {
    const result = threshold('5000000', ['20000000', '20000000']);
    expect(result.approvedExposureMinor).toBe('40000000');
    expect(result.cumulativeExposureMinor).toBe('45000000');
    expect(result.requiresSecondApproval).toBe(true);
  });

  it('counts other pending proposals, each once', () => {
    const result = calculateThreshold({
      originalValueMinor: ORIGINAL,
      proposal: { id: 'this', amountDeltaMinor: '10000000' },
      approved: [],
      // The proposal itself appears among the open variations: not counted twice.
      pending: [
        { id: 'this', amountDeltaMinor: '10000000' },
        { id: 'p1', amountDeltaMinor: '35000000' },
      ],
      now,
      calculatedOn: 'initial_decision',
    });
    expect(result.pendingVariationIds).toEqual(['p1']);
    expect(result.cumulativeExposureMinor).toBe('45000000');
    expect(result.requiresSecondApproval).toBe(true);
    expect(result.calculatedOn).toBe('initial_decision');
  });

  it('uses absolute values, so an increase and a decrease can’t cancel out', () => {
    const result = threshold('-25000000', ['25000000']);
    expect(result.proposalExposureMinor).toBe('25000000');
    expect(result.cumulativeExposureMinor).toBe('50000000');
    expect(result.requiresSecondApproval).toBe(true);
  });

  it('records the variations it used', () => {
    const result = threshold('1', ['2'], ['3']);
    expect(result.approvedVariationIds).toEqual(['a0']);
    expect(result.pendingVariationIds).toEqual(['p0']);
    expect(result.computedAt).toBe(now.toISOString());
  });

  it('needs no second approval for a scope-only change with nothing approved', () => {
    expect(threshold('0').requiresSecondApproval).toBe(false);
  });
});

describe('contract value and end date (D-05)', () => {
  it('adds approved increases and decreases to the original value', () => {
    expect(currentContractValue('45000000000', ['3000000000'])).toBe(
      '48000000000',
    );
    expect(
      currentContractValue('45000000000', ['3000000000', '-1000000000']),
    ).toBe('47000000000');
  });

  it('moves the original end date by the net approved days', () => {
    expect(revisedEndDate('2027-11-30', [30])).toBe('2027-12-30');
    expect(revisedEndDate('2027-11-30', [30, -10])).toBe('2027-12-20');
    expect(revisedEndDate('2027-11-30', [-5])).toBe('2027-11-25');
  });

  it('has no revised end date when the net is zero', () => {
    expect(revisedEndDate('2027-11-30', [10, -10])).toBeNull();
    expect(revisedEndDate('2027-11-30', [])).toBeNull();
  });

  it('counts calendar days across months, years and leap days', () => {
    expect(addCalendarDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addCalendarDays('2027-12-31', 1)).toBe('2028-01-01');
    expect(addCalendarDays('2027-03-01', -1)).toBe('2027-02-28');
  });
});

describe('category', () => {
  it('ties the category to what changes', () => {
    expect(() => assertCategoryMatches(C.SCOPE, 0n, 0)).not.toThrow();
    expect(() => assertCategoryMatches(C.COST, 5n, 0)).not.toThrow();
    expect(() => assertCategoryMatches(C.TIME, 0n, -3)).not.toThrow();
    expect(() => assertCategoryMatches(C.COMBINED, 5n, 3)).not.toThrow();
    expect(() => assertCategoryMatches(C.SCOPE, 5n, 0)).toThrow(
      /scope variation/,
    );
    expect(() => assertCategoryMatches(C.COST, 0n, 0)).toThrow(
      /cost variation/,
    );
    expect(() => assertCategoryMatches(C.COST, 5n, 2)).toThrow(
      /cost variation/,
    );
    expect(() => assertCategoryMatches(C.TIME, 5n, 2)).toThrow(
      /time variation/,
    );
    expect(() => assertCategoryMatches(C.COMBINED, 0n, 0)).toThrow(/combined/);
  });
});

describe('workflow', () => {
  it('allows each action only from its statuses', () => {
    expect(() => assertVariationTransition(S.DRAFT, 'submit')).not.toThrow();
    expect(() => assertVariationTransition(S.SUBMITTED, 'submit')).toThrow();
    expect(() =>
      assertVariationTransition(S.RESUBMITTED, 'startReview'),
    ).not.toThrow();
    expect(() =>
      assertVariationTransition(S.MORE_INFORMATION_REQUIRED, 'resubmit'),
    ).not.toThrow();
    expect(() =>
      assertVariationTransition(S.UNDER_REVIEW, 'initialDecision'),
    ).not.toThrow();
    expect(() =>
      assertVariationTransition(S.PENDING_SECOND_APPROVAL, 'initialDecision'),
    ).toThrow();
    expect(() =>
      assertVariationTransition(S.PENDING_SECOND_APPROVAL, 'secondDecision'),
    ).not.toThrow();
    expect(() =>
      assertVariationTransition(S.UNDER_REVIEW, 'secondDecision'),
    ).toThrow();
  });

  it('can withdraw until final approval, never after', () => {
    for (const status of [
      S.DRAFT,
      S.SUBMITTED,
      S.UNDER_REVIEW,
      S.MORE_INFORMATION_REQUIRED,
      S.RESUBMITTED,
      S.PENDING_SECOND_APPROVAL,
    ]) {
      expect(() => assertVariationTransition(status, 'withdraw')).not.toThrow();
    }
    for (const status of [S.APPROVED, S.REJECTED, S.WITHDRAWN]) {
      expect(() => assertVariationTransition(status, 'withdraw')).toThrow();
    }
  });

  it('edits only drafts and variations the client asked about (D-06)', () => {
    expect(isVariationEditable(S.DRAFT)).toBe(true);
    expect(isVariationEditable(S.MORE_INFORMATION_REQUIRED)).toBe(true);
    expect(isVariationEditable(S.SUBMITTED)).toBe(false);
    expect(() => assertVariationEditable(S.APPROVED)).toThrow(
      /raise a new variation/,
    );
    expect(() => assertVariationEditable(S.UNDER_REVIEW)).toThrow(
      /while the client reviews it/,
    );
  });

  it('requires a reason', () => {
    expect(() => requireReason('  ', 'the decision')).toThrow(/Give a reason/);
    expect(requireReason('  Agreed on site.  ', 'the decision')).toBe(
      'Agreed on site.',
    );
    expect(() => requireReason('x'.repeat(2001), 'the decision')).toThrow(
      /2,000/,
    );
  });

  it('numbers references per contract', () => {
    expect(variationReference(1)).toBe('VAR-001');
    expect(variationReference(42)).toBe('VAR-042');
    expect(variationReference(1234)).toBe('VAR-1234');
  });
});
