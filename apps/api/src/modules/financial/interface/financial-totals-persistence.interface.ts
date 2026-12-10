import type { ECurrencyCode } from '@contractflow/contracts-schema';

/** Injection token for invoice and payment totals by contract party. */
export const FINANCIAL_TOTALS_READER = Symbol('FINANCIAL_TOTALS_READER');

/**
 * Which way the payment goes for the party: `issued` invoices it sent (payments
 * coming in), `billed` invoices sent to it (payments going out).
 */
export type InvoiceDirection = 'issued' | 'billed';

/**
 * One party's invoice totals in one direction and currency. Amounts are minor
 * units as decimal integer strings.
 *
 * - `invoicedMinor`: net payable of invoices submitted or later.
 * - `approvedMinor`: payments approved and not yet confirmed received.
 * - `paidMinor`: payments confirmed received (the invoices' amount paid).
 * - `outstandingMinor`: net payable less amount paid, on certified invoices
 *   not yet paid in full.
 */
export interface IPartyFinancialTotals {
  partyId: string;
  direction: InvoiceDirection;
  currencyCode: ECurrencyCode;
  invoicedMinor: string;
  approvedMinor: string;
  paidMinor: string;
  outstandingMinor: string;
}

export interface IFinancialTotalsReader {
  totalsForParties(partyIds: string[]): Promise<IPartyFinancialTotals[]>;
}
