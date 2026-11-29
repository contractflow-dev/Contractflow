import { describe, expect, it } from 'vitest';
import { EInvoiceStatus } from '@contractflow/contracts-schema';
import { paymentReference, settle } from './payment.rules';

describe('payment rules', () => {
  it('numbers payments on the contract', () => {
    expect(paymentReference(1)).toBe('PAY-001');
    expect(paymentReference(1234)).toBe('PAY-1234');
  });

  it('marks an invoice partly paid, then paid', () => {
    expect(settle(0n, 400n, 1_000n)).toEqual({
      amountPaidMinor: 400n,
      status: EInvoiceStatus.PARTIALLY_PAID,
    });
    expect(settle(400n, 600n, 1_000n)).toEqual({
      amountPaidMinor: 1_000n,
      status: EInvoiceStatus.PAID,
    });
  });

  it('never overpays', () => {
    expect(() => settle(400n, 601n, 1_000n)).toThrow(/overpay/);
    expect(() => settle(0n, 0n, 1_000n)).toThrow(/overpay/);
  });
});
