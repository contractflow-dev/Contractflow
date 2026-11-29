import { BadRequestException } from '@nestjs/common';
import { EInvoiceAdjustmentType } from '@contractflow/contracts-schema';

/**
 * Pure invoice rules (decisions of 30 November 2026). Amounts are integer
 * minor units as bigint; rates are basis points. Rounding is down (floor)
 * for each deduction and addition, so nobody is charged a fraction.
 */

const FULL_BPS = 10_000n;

/** `INV-001`. */
export function invoiceNumber(sequence: number): string {
  return `INV-${String(sequence).padStart(3, '0')}`;
}

/** A milestone's amount times its approved share. */
export function approvedAmount(
  amountMinor: string,
  approvedBps: number,
): bigint {
  return (BigInt(amountMinor) * BigInt(approvedBps)) / FULL_BPS;
}

function share(base: bigint, rateBps: number): bigint {
  return (base * BigInt(rateBps)) / FULL_BPS;
}

export interface IAdjustmentDraft {
  adjustmentType: EInvoiceAdjustmentType;
  description: string;
  rateBps: number;
  baseAmountMinor: bigint;
  /** Negative for a deduction. */
  amountMinor: bigint;
}

/**
 * The invoice's totals. Retention and advance recovery follow the
 * contract's rates; advance recovery stops once the whole advance (the
 * original value times the advance rate) has been recovered. VAT is added
 * and withholding tax deducted at the rates the contractor entered.
 */
export function calculateInvoice(input: {
  lineAmounts: readonly bigint[];
  retentionRateBps: number;
  advancePaymentRateBps: number | null;
  originalValueMinor: string;
  advanceRecoveredMinor: bigint;
  vatRateBps: number;
  withholdingTaxRateBps: number;
}): {
  grossMinor: bigint;
  adjustments: IAdjustmentDraft[];
  adjustmentsTotalMinor: bigint;
  netPayableMinor: bigint;
} {
  const gross = input.lineAmounts.reduce((total, amount) => total + amount, 0n);
  const adjustments: IAdjustmentDraft[] = [];
  if (input.retentionRateBps > 0) {
    adjustments.push({
      adjustmentType: EInvoiceAdjustmentType.RETENTION,
      description: 'Retention',
      rateBps: input.retentionRateBps,
      baseAmountMinor: gross,
      amountMinor: -share(gross, input.retentionRateBps),
    });
  }
  const advanceRate = input.advancePaymentRateBps ?? 0;
  if (advanceRate > 0) {
    const total = share(BigInt(input.originalValueMinor), advanceRate);
    const left = total - input.advanceRecoveredMinor;
    const recovery = left > 0n ? minBig(share(gross, advanceRate), left) : 0n;
    if (recovery > 0n) {
      adjustments.push({
        adjustmentType: EInvoiceAdjustmentType.ADVANCE_PAYMENT,
        description: 'Advance payment recovery',
        rateBps: advanceRate,
        baseAmountMinor: gross,
        amountMinor: -recovery,
      });
    }
  }
  if (input.vatRateBps > 0) {
    adjustments.push({
      adjustmentType: EInvoiceAdjustmentType.VAT,
      description: 'VAT',
      rateBps: input.vatRateBps,
      baseAmountMinor: gross,
      amountMinor: share(gross, input.vatRateBps),
    });
  }
  if (input.withholdingTaxRateBps > 0) {
    adjustments.push({
      adjustmentType: EInvoiceAdjustmentType.WITHHOLDING_TAX,
      description: 'Withholding tax',
      rateBps: input.withholdingTaxRateBps,
      baseAmountMinor: gross,
      amountMinor: -share(gross, input.withholdingTaxRateBps),
    });
  }
  const total = adjustments.reduce((sum, row) => sum + row.amountMinor, 0n);
  return {
    grossMinor: gross,
    adjustments,
    adjustmentsTotalMinor: total,
    netPayableMinor: gross + total,
  };
}

/**
 * Each line bills an approved payment milestone, once per invoice, for more
 * than nothing and no more than what remains billable on it.
 */
export function assertLines(
  lines: ReadonlyArray<{ milestoneId: string; amountMinor: bigint }>,
  billable: ReadonlyMap<string, { title: string; billableMinor: bigint }>,
): void {
  if (!lines.length) {
    throw new BadRequestException(
      'An invoice needs at least one milestone line.',
    );
  }
  const seen = new Set<string>();
  for (const line of lines) {
    if (seen.has(line.milestoneId)) {
      throw new BadRequestException(
        'Each milestone can be billed once per invoice.',
      );
    }
    seen.add(line.milestoneId);
    const milestone = billable.get(line.milestoneId);
    if (!milestone) {
      throw new BadRequestException(
        'Invoice lines must be approved payment milestones of this contract.',
      );
    }
    if (line.amountMinor <= 0n) {
      throw new BadRequestException(
        `Bill more than nothing for “${milestone.title}”.`,
      );
    }
    if (line.amountMinor > milestone.billableMinor) {
      throw new BadRequestException(
        `“${milestone.title}” has only ${milestone.billableMinor.toString()} (minor units) of approved work left to invoice.`,
      );
    }
  }
}

/** A warning, not a refusal, when billing would pass the current value. */
export function overValueWarning(
  billedBeforeMinor: bigint,
  grossMinor: bigint,
  currentValueMinor: string,
): string | null {
  return billedBeforeMinor + grossMinor > BigInt(currentValueMinor)
    ? 'With this invoice, the total billed would exceed the contract’s current value.'
    : null;
}

export function assertPeriod(periodStart: string, periodEnd: string): void {
  if (periodEnd < periodStart) {
    throw new BadRequestException(
      'The billing period must end on or after its start.',
    );
  }
}

/** `YYYY-MM-DD` plus calendar days. */
export function addDays(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function minBig(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}
