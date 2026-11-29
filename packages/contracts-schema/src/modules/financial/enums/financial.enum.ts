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
/**
 * A payment's place in its life: the client's finance role records it, a
 * Finance Director other than the recorder approves or rejects it, and the
 * contractor's finance role confirms receipt. Only a received payment counts
 * towards the invoice's amount paid. The recorder can cancel it before it is
 * decided.
 */
export enum EPaymentStatus {
  PENDING_APPROVAL = "pending_approval",
  APPROVED = "approved",
  REJECTED = "rejected",
  CANCELLED = "cancelled",
  RECEIVED = "received",
}

/** Payments that hold part of an invoice's net payable. */
export const OPEN_PAYMENT_STATUSES: readonly EPaymentStatus[] = [
  EPaymentStatus.PENDING_APPROVAL,
  EPaymentStatus.APPROVED,
  EPaymentStatus.RECEIVED,
];