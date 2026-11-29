import { describe, expect, it } from 'vitest';
import { EInvoiceAdjustmentType } from '@contractflow/contracts-schema';
import {
  addDays,
  approvedAmount,
  assertLines,
  assertPeriod,
  calculateInvoice,
  invoiceNumber,
  overValueWarning,
} from './invoice.rules';

describe('invoice amounts', () => {
  it('bills a milestone’s approved share', () => {
    expect(approvedAmount('10000000', 10_000)).toBe(10_000_000n);
    expect(approvedAmount('10000000', 8_000)).toBe(8_000_000n);
    expect(approvedAmount('333', 5_000)).toBe(166n); // rounded down
  });

  it('deducts retention and advance recovery, adds VAT, deducts withholding tax', () => {
    const result = calculateInvoice({
      lineAmounts: [6_000_000n, 4_000_000n],
      retentionRateBps: 500,
      advancePaymentRateBps: 1_000,
      originalValueMinor: '100000000',
      advanceRecoveredMinor: 0n,
      vatRateBps: 750,
      withholdingTaxRateBps: 500,
    });
    expect(result.grossMinor).toBe(10_000_000n);
    expect(
      result.adjustments.map(({ adjustmentType, amountMinor }) => [
        adjustmentType,
        amountMinor,
      ]),
    ).toEqual([
      [EInvoiceAdjustmentType.RETENTION, -500_000n],
      [EInvoiceAdjustmentType.ADVANCE_PAYMENT, -1_000_000n],
      [EInvoiceAdjustmentType.VAT, 750_000n],
      [EInvoiceAdjustmentType.WITHHOLDING_TAX, -500_000n],
    ]);
    expect(result.adjustmentsTotalMinor).toBe(-1_250_000n);
    expect(result.netPayableMinor).toBe(8_750_000n);
  });

  it('stops recovering the advance once it is recovered', () => {
    const base = {
      lineAmounts: [10_000_000n],
      retentionRateBps: 0,
      advancePaymentRateBps: 1_000,
      originalValueMinor: '100000000', // advance of 10,000,000
      vatRateBps: 0,
      withholdingTaxRateBps: 0,
    };
    expect(
      calculateInvoice({ ...base, advanceRecoveredMinor: 9_400_000n })
        .adjustments[0].amountMinor,
    ).toBe(-600_000n);
    expect(
      calculateInvoice({ ...base, advanceRecoveredMinor: 10_000_000n })
        .adjustments,
    ).toEqual([]);
  });

  it('has no adjustments when nothing applies', () => {
    const result = calculateInvoice({
      lineAmounts: [5n],
      retentionRateBps: 0,
      advancePaymentRateBps: null,
      originalValueMinor: '100',
      advanceRecoveredMinor: 0n,
      vatRateBps: 0,
      withholdingTaxRateBps: 0,
    });
    expect(result).toMatchObject({
      grossMinor: 5n,
      adjustments: [],
      netPayableMinor: 5n,
    });
  });
});

describe('invoice lines', () => {
  const billable = new Map([
    ['m1', { title: 'Foundations', billableMinor: 1_000n }],
    ['m2', { title: 'Steelwork', billableMinor: 0n }],
  ]);

  it('takes approved milestones within what remains', () => {
    expect(() =>
      assertLines([{ milestoneId: 'm1', amountMinor: 1_000n }], billable),
    ).not.toThrow();
  });

  it('refuses unapproved milestones, overbilling, repeats and empty invoices', () => {
    expect(() =>
      assertLines([{ milestoneId: 'mX', amountMinor: 1n }], billable),
    ).toThrow(/approved payment milestones/);
    expect(() =>
      assertLines([{ milestoneId: 'm1', amountMinor: 1_001n }], billable),
    ).toThrow(/left to invoice/);
    expect(() =>
      assertLines([{ milestoneId: 'm2', amountMinor: 1n }], billable),
    ).toThrow(/left to invoice/);
    expect(() =>
      assertLines(
        [
          { milestoneId: 'm1', amountMinor: 1n },
          { milestoneId: 'm1', amountMinor: 1n },
        ],
        billable,
      ),
    ).toThrow(/once per invoice/);
    expect(() => assertLines([], billable)).toThrow(/at least one/);
  });

  it('warns, without refusing, past the current value', () => {
    expect(overValueWarning(90n, 10n, '100')).toBeNull();
    expect(overValueWarning(90n, 11n, '100')).toMatch(
      /exceed the contract’s current value/,
    );
  });

  it('numbers invoices, checks periods and counts days', () => {
    expect(invoiceNumber(7)).toBe('INV-007');
    expect(() => assertPeriod('2027-02-01', '2027-01-31')).toThrow(
      /end on or after/,
    );
    expect(addDays('2027-01-31', 30)).toBe('2027-03-02');
  });
});
