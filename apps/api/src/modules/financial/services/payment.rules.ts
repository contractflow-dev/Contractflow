import { EInvoiceStatus } from '@contractflow/contracts-schema';

/** `PAY-001`, unique on the contract. */
export function paymentReference(sequence: number): string {
  return `PAY-${String(sequence).padStart(3, '0')}`;
}

/**
 * The invoice after a payment is received: its amount paid and whether that
 * covers the net payable (paid) or not yet (partly paid). Recording already
 * refused anything beyond the net payable; this refuses it again.
 */
export function settle(
  amountPaidMinor: bigint,
  receivedMinor: bigint,
  netPayableMinor: bigint,
): { amountPaidMinor: bigint; status: EInvoiceStatus } {
  const paid = amountPaidMinor + receivedMinor;
  if (receivedMinor <= 0n || paid > netPayableMinor) {
    throw new Error('A received payment would overpay the invoice.');
  }
  return {
    amountPaidMinor: paid,
    status:
      paid === netPayableMinor
        ? EInvoiceStatus.PAID
        : EInvoiceStatus.PARTIALLY_PAID,
  };
}
