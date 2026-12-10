import type { EntityManager } from 'typeorm';
import {
  BILLED_INVOICE_STATUSES,
  EInvoiceStatus,
  EPaymentStatus,
  type ECurrencyCode,
} from '@contractflow/contracts-schema';
import type {
  IFinancialTotalsReader,
  IPartyFinancialTotals,
  InvoiceDirection,
} from '../interface/financial-totals-persistence.interface';

/** Certified invoices with an amount still due. */
const OWING_STATUSES: readonly EInvoiceStatus[] = [
  EInvoiceStatus.CERTIFIED,
  EInvoiceStatus.PARTIALLY_PAID,
];

/**
 * Totals per party, direction and currency. `$1` is the party ids; an
 * invoice counts for the party that issued it or the party it is billed to.
 * Amounts are summed as `bigint` and returned as text, never as a number.
 */
const TOTALS_SQL = `
  WITH inv AS (
    SELECT i.id, i.currency_code, i.status, i.net_payable_minor,
           i.amount_paid_minor,
           CASE WHEN i.issued_by_party_id = ANY($1)
                THEN i.issued_by_party_id ELSE i.billed_to_party_id
           END AS party_id,
           CASE WHEN i.issued_by_party_id = ANY($1)
                THEN 'issued' ELSE 'billed'
           END AS direction
      FROM invoice i
     WHERE i.issued_by_party_id = ANY($1)
        OR i.billed_to_party_id = ANY($1)
  ),
  approved AS (
    SELECT p.invoice_id, SUM(p.amount_minor)::bigint AS amount
      FROM payment p
      JOIN inv ON inv.id = p.invoice_id
     WHERE p.status = $4
     GROUP BY p.invoice_id
  )
  SELECT inv.party_id AS "partyId",
         inv.direction AS "direction",
         inv.currency_code AS "currencyCode",
         COALESCE(SUM(inv.net_payable_minor)
           FILTER (WHERE inv.status::text = ANY($2)), 0)::text AS "invoicedMinor",
         COALESCE(SUM(approved.amount), 0)::text AS "approvedMinor",
         COALESCE(SUM(inv.amount_paid_minor)
           FILTER (WHERE inv.status::text = ANY($2)), 0)::text AS "paidMinor",
         COALESCE(SUM(inv.net_payable_minor - inv.amount_paid_minor)
           FILTER (WHERE inv.status::text = ANY($3)), 0)::text AS "outstandingMinor"
    FROM inv
    LEFT JOIN approved ON approved.invoice_id = inv.id
   GROUP BY inv.party_id, inv.direction, inv.currency_code
   ORDER BY inv.party_id, inv.direction, inv.currency_code
`;

interface TotalsRow {
  partyId: string;
  direction: InvoiceDirection;
  currencyCode: string;
  invoicedMinor: string;
  approvedMinor: string;
  paidMinor: string;
  outstandingMinor: string;
}

export class TypeOrmFinancialTotalsReader implements IFinancialTotalsReader {
  constructor(private readonly manager: EntityManager) {}

  async totalsForParties(partyIds: string[]): Promise<IPartyFinancialTotals[]> {
    if (partyIds.length === 0) return [];
    const rows = (await this.manager.query(TOTALS_SQL, [
      partyIds,
      [...BILLED_INVOICE_STATUSES],
      [...OWING_STATUSES],
      EPaymentStatus.APPROVED,
    ])) as TotalsRow[];
    return rows.map((row) => ({
      ...row,
      // char(3) comes back padded on some drivers.
      currencyCode: row.currencyCode.trim() as ECurrencyCode,
    }));
  }
}
