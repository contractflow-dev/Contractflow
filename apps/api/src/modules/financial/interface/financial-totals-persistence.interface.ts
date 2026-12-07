import type { ECurrencyCode } from '@contractflow/contracts-schema';

/** Injection token for invoice and payment totals by contract party. */
export const FINANCIAL_TOTALS_READER = Symbol('FINANCIAL_TOTALS_READER');

/**
 * Which way the money goes for the party: `issued` invoices it sent (money
 * coming in), `billed` invoices sent to it (money going out).
 */
export type MoneyDirection = 'issued' | 'billed';

/**
 * One party's invoice money in one direction and currency. Amounts are minor
 * units as decimal integer strings.
 *
 * - `invoicedMinor`: net payable of invoices submitted or later.
 * - `approvedMinor`: payments approved and not yet confirmed received.
 * - `paidMinor`: payments confirmed received (the invoices' amount paid).
 * - `outstandingMinor`: net payable less amount paid, on certified invoices
 *   not yet paid in full.
 */
export interface IPartyMoneyRecord {
  partyId: string;
  direction: MoneyDirection;
  currencyCode: ECurrencyCode;
  invoicedMinor: string;
  approvedMinor: string;
  paidMinor: string;
  outstandingMinor: string;
}

export interface IFinancialTotalsReader {
  totalsForParties(partyIds: string[]): Promise<IPartyMoneyRecord[]>;
}
