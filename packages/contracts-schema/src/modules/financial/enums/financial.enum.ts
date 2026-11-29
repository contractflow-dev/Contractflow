export enum EInvoiceAdjustmentType{
    VAT = 'vat',
    WITHHOLDING_TAX = 'withholding_tax',
    RETENTION = 'retention',
    ADVANCE_PAYMENT = 'advance_payment',
    DISCOUNT = 'discount',
    PENALTY = 'penalty',
    LATE_PAYMENT_INTEREST = 'late_payment_interest',
    PRICE_ADJUSTMENT = 'price_adjustment',
    VARIATION = 'variation',
    CLAIM = 'claim',
    CREDIT_NOTE = 'credit_note',
    DEBIT_NOTE = 'debit_note',
    REVISION = 'revision',
    OTHER = 'other'
}
export enum EInvoiceType{
    INTERIM = 'interim',
    FINAL = 'final',
    ADVANCE = 'advance',
    RETENTION = 'retention',
    VARIATION = 'variation',
    CLAIM = 'claim',
    DEBIT_NOTE = 'debit_note',
    CREDIT_NOTE = 'credit_note',
    PROFORMA = 'proforma',
    MISCELLANEOUS = 'miscellaneous'
}
/**
 * An invoice's place in its life. The contractor's finance role drafts and
 * submits it; the client's finance role certifies or rejects it. A rejected
 * invoice stays on file and a new one resubmits it. Payments (next) move a
 * certified invoice to partly paid and paid.
 */
export enum EInvoiceStatus {
  DRAFT = "draft",
  SUBMITTED = "submitted",
  CERTIFIED = "certified",
  REJECTED = "rejected",
  CANCELLED = "cancelled",
  PARTIALLY_PAID = "partially_paid",
  PAID = "paid",
}

/** Statuses whose lines count as billed. */
export const BILLED_INVOICE_STATUSES: readonly EInvoiceStatus[] = [
  EInvoiceStatus.SUBMITTED,
  EInvoiceStatus.CERTIFIED,
  EInvoiceStatus.PARTIALLY_PAID,
  EInvoiceStatus.PAID,
];
export enum EPaymentMethod{
    BANK_TRANSFER = 'bank_transfer',
    CHEQUE = 'cheque',
    CASH = 'cash',
    CARD = 'card',
    MOBILE_MONEY = 'mobile_money',
    LETTER_OF_CREDIT = 'letter_of_credit',
    ADVANCE = 'advance',
    ESCROW = 'escrow',
    OTHER = 'other'
}
export enum EPaymentStatus{
    PENDING = 'pending',
    INITIATED = 'initiated',
    PROCESSING = 'processing',
    AUTHORIZED = 'authorized',
    COMPLETED = 'completed',
    PARTIALLY_PAID = 'partially_paid',
    FAILED = 'failed',
    REVERSED = 'reversed',
    DISPUTED = 'disputed',
    CANCELLED = 'cancelled',
    HOLD = 'hold'
}