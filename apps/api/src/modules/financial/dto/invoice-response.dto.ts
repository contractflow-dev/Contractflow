import type {
  Invoice as InvoiceResponse,
  InvoiceAdjustmentLine,
  InvoiceLine,
} from '@contractflow/contracts-schema';
import {
  toIntegerString,
  toNullableDateOnly,
  toNullableText,
  toNullableTimestamp,
  toDateOnly,
  toTimestamp,
} from '../../../common/dto/response-values';
import type {
  InvoiceAdjustment,
  InvoiceLineItem,
} from '../entities/invoice-parts.entity';
import type { Invoice } from '../entities/invoice.entity';

export function toInvoiceResponse(invoice: Invoice): InvoiceResponse {
  return {
    id: invoice.id,
    contractId: invoice.contractId,
    issuedByPartyId: invoice.issuedByPartyId,
    billedToPartyId: invoice.billedToPartyId,
    invoiceNumber: invoice.invoiceNumber,
    sequence: invoice.sequence,
    invoiceType: invoice.invoiceType,
    status: invoice.status,
    issueDate: toNullableDateOnly(invoice.issueDate),
    dueDate: toNullableDateOnly(invoice.dueDate),
    periodStart: toDateOnly(invoice.periodStart),
    periodEnd: toDateOnly(invoice.periodEnd),
    currencyCode: invoice.currencyCode,
    grossAmountMinor: toIntegerString(invoice.grossAmountMinor),
    adjustmentsTotalMinor: toIntegerString(invoice.adjustmentsTotalMinor),
    netPayableMinor: toIntegerString(invoice.netPayableMinor),
    amountPaidMinor: toIntegerString(invoice.amountPaidMinor),
    vatRateBps: invoice.vatRateBps,
    withholdingTaxRateBps: invoice.withholdingTaxRateBps,
    resubmitsInvoiceId: invoice.resubmitsInvoiceId ?? null,
    createdById: invoice.createdById,
    submittedAt: toNullableTimestamp(invoice.submittedAt),
    submittedById: invoice.submittedById ?? null,
    certifiedAt: toNullableTimestamp(invoice.certifiedAt),
    certifiedById: invoice.certifiedById ?? null,
    certificationNote: toNullableText(invoice.certificationNote),
    rejectedAt: toNullableTimestamp(invoice.rejectedAt),
    rejectedById: invoice.rejectedById ?? null,
    rejectionReason: toNullableText(invoice.rejectionReason),
    createdAt: toTimestamp(invoice.createdAt),
    updatedAt: toTimestamp(invoice.updatedAt),
  };
}

export function toInvoiceLine(
  line: InvoiceLineItem & { milestoneTitle: string },
): InvoiceLine {
  return {
    id: line.id,
    lineNumber: line.lineNumber,
    milestoneId: line.milestoneId,
    milestoneTitle: line.milestoneTitle,
    description: line.description,
    amountMinor: toIntegerString(line.amountMinor),
  };
}

export function toInvoiceAdjustmentLine(
  row: InvoiceAdjustment,
): InvoiceAdjustmentLine {
  return {
    id: row.id,
    adjustmentType: row.adjustmentType,
    description: row.description,
    rateBps: row.rateBps,
    baseAmountMinor: toIntegerString(row.baseAmountMinor),
    amountMinor: toIntegerString(row.amountMinor),
  };
}
