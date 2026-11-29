import type {
  DateOnlyString,
  TimestampString,
} from "../../../common/interfaces/workspace-values.interface.js";
import type { MinorAmount } from "../../../common/money/minor-amount.js";
import type { ECurrencyCode } from "../../identity/enums/identity.enum.js";
import type {
  EInvoiceAdjustmentType,
  EInvoiceStatus,
  EInvoiceType,
  EPaymentMethod,
  EPaymentStatus,
} from "../enums/financial.enum.js";

/**
 * `GET /contract/invoices`: an invoice from the contractor to the client,
 * Finance workspace. A draft is visible to the issuing company only. Amounts
 * are in the contract's currency; deductions are negative.
 */
export interface Invoice {
  id: string;
  contractId: string;
  issuedByPartyId: string;
  billedToPartyId: string;
  /** `INV-001`, unique on the contract. */
  invoiceNumber: string;
  sequence: number;
  invoiceType: EInvoiceType;
  status: EInvoiceStatus;
  /** Set when submitted, in the contract's time zone. */
  issueDate: DateOnlyString | null;
  /** The issue date plus the contract's payment terms. */
  dueDate: DateOnlyString | null;
  periodStart: DateOnlyString;
  periodEnd: DateOnlyString;
  currencyCode: ECurrencyCode;
  grossAmountMinor: MinorAmount;
  adjustmentsTotalMinor: MinorAmount;
  netPayableMinor: MinorAmount;
  amountPaidMinor: MinorAmount;
  vatRateBps: number;
  withholdingTaxRateBps: number;
  /** The rejected invoice this one resubmits, if any. */
  resubmitsInvoiceId: string | null;
  createdById: string;
  submittedAt: TimestampString | null;
  submittedById: string | null;
  certifiedAt: TimestampString | null;
  certifiedById: string | null;
  certificationNote: string | null;
  rejectedAt: TimestampString | null;
  rejectedById: string | null;
  rejectionReason: string | null;
  createdAt: TimestampString;
  updatedAt: TimestampString;
}

/** One line: an approved payment milestone, or part of it. */
export interface InvoiceLine {
  id: string;
  lineNumber: number;
  milestoneId: string;
  milestoneTitle: string;
  description: string;
  amountMinor: MinorAmount;
}

/** A deduction or addition, calculated by the API. */
export interface InvoiceAdjustmentLine {
  id: string;
  adjustmentType: EInvoiceAdjustmentType;
  description: string;
  rateBps: number;
  baseAmountMinor: MinorAmount;
  /** Negative for a deduction (retention, advance recovery, withholding tax). */
  amountMinor: MinorAmount;
}

/** A supporting document of an invoice, at the version attached. */
export interface InvoiceAttachment {
  id: string;
  documentId: string;
  documentVersionId: string;
  caption: string | null;
  title: string;
  fileName: string;
  versionNumber: number;
}

/** `GET /contract/invoices/:id`: the invoice with its lines and record. */
export interface InvoiceDetail extends Invoice {
  lines: InvoiceLine[];
  adjustments: InvoiceAdjustmentLine[];
  attachments: InvoiceAttachment[];
  /** Warnings, such as billing beyond the contract's current value. */
  warnings: string[];
  /** The rejected invoice this resubmits. */
  resubmits: {
    id: string;
    invoiceNumber: string;
    rejectionReason: string | null;
  } | null;
  /** A later invoice that resubmits this one, if it was rejected. */
  resubmittedBy: {
    id: string;
    invoiceNumber: string;
    status: EInvoiceStatus;
  } | null;
}

/**
 * `GET /contract/invoices/billable-milestones`: approved payment milestones
 * with what can still be invoiced on them.
 */
export interface BillableMilestone {
  milestoneId: string;
  title: string;
  stageName: string | null;
  amountMinor: MinorAmount;
  approvedBps: number;
  /** The milestone amount times its approved share. */
  approvedAmountMinor: MinorAmount;
  /** On submitted, certified and paid invoices. */
  invoicedMinor: MinorAmount;
  billableMinor: MinorAmount;
}

/** `GET /contract/invoices/summary`: the contract's financial position. */
export interface FinanceSummary {
  currencyCode: ECurrencyCode;
  originalValueMinor: MinorAmount;
  currentValueMinor: MinorAmount;
  /** Gross on submitted, certified and paid invoices. */
  billedMinor: MinorAmount;
  /** Gross on certified and paid invoices. */
  certifiedMinor: MinorAmount;
  paidMinor: MinorAmount;
  /** Retention deducted on certified and paid invoices. */
  retentionHeldMinor: MinorAmount;
  /** The end of the defects liability period, when retention is released. */
  retentionReleaseDate: DateOnlyString;
  advanceTotalMinor: MinorAmount;
  advanceRecoveredMinor: MinorAmount;
  awaitingCertification: number;
  /** Recorded payments waiting for a Finance Director. */
  paymentsAwaitingApproval: number;
  /** Approved payments the contractor hasn't confirmed receiving. */
  paymentsAwaitingReceipt: number;
}

export interface InvoiceLineInput {
  milestoneId: string;
  amountMinor: MinorAmount;
  description?: string | null;
}

export interface InvoiceAttachmentReference {
  documentId: string;
  caption?: string | null;
}

/** `POST /contract/invoices`: the contractor's finance role. A draft. */
export interface CreateInvoiceRequest {
  invoiceType: EInvoiceType.INTERIM | EInvoiceType.FINAL;
  periodStart: DateOnlyString;
  periodEnd: DateOnlyString;
  vatRateBps?: number;
  withholdingTaxRateBps?: number;
  lines: InvoiceLineInput[];
  attachments?: InvoiceAttachmentReference[];
  resubmitsInvoiceId?: string | null;
}

/** `PATCH /contract/invoices/:id`: a draft. Lists sent replace the current ones. */
export type UpdateInvoiceRequest = Partial<
  Omit<CreateInvoiceRequest, "resubmitsInvoiceId">
>;

export interface CertifyInvoiceRequest {
  note?: string | null;
}

export interface RejectInvoiceRequest {
  reason: string;
}

export interface InvoiceListQuery {
  status?: EInvoiceStatus;
  /** Invoice number. */
  search?: string;
}

/**
 * `GET /contract/payments`, Finance workspace: a payment against a certified
 * invoice, in the invoice's currency. The contractor sees payments once they
 * are approved. The idempotency key that de-duplicates recording requests is
 * internal and never returned.
 */
export interface Payment {
  id: string;
  contractId: string;
  invoiceId: string;
  invoiceNumber: string;
  /** `PAY-001`, unique on the contract. */
  paymentReference: string;
  sequence: number;
  amountMinor: MinorAmount;
  currencyCode: ECurrencyCode;
  paymentMethod: EPaymentMethod;
  status: EPaymentStatus;
  /** When the money was paid, as the payer records it. */
  paymentDate: DateOnlyString;
  /** The bank's or cheque's reference, if any. */
  externalReference: string | null;
  notes: string | null;
  recordedAt: TimestampString;
  recordedById: string;
  approvedAt: TimestampString | null;
  approvedById: string | null;
  rejectedAt: TimestampString | null;
  rejectedById: string | null;
  rejectionReason: string | null;
  cancelledAt: TimestampString | null;
  cancelledById: string | null;
  receiptConfirmedAt: TimestampString | null;
  receiptConfirmedById: string | null;
  createdAt: TimestampString;
  updatedAt: TimestampString;
}

/** `POST /contract/payments`: the client's Finance Officer or Director. */
export interface RecordPaymentRequest {
  invoiceId: string;
  amountMinor: MinorAmount;
  paymentMethod: EPaymentMethod;
  paymentDate: DateOnlyString;
  externalReference?: string | null;
  notes?: string | null;
  /**
   * A key the client generates once per payment it means to record; a retry
   * with the same key returns the payment already recorded.
   */
  idempotencyKey: string;
}

export interface RejectPaymentRequest {
  reason: string;
}

export interface PaymentListQuery {
  status?: EPaymentStatus;
  invoiceId?: string;
}
