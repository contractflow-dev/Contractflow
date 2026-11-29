import type { Payment as PaymentResponse } from '@contractflow/contracts-schema';
import {
  toDateOnly,
  toIntegerString,
  toNullableText,
  toNullableTimestamp,
  toTimestamp,
} from '../../../common/dto/response-values';
import type { Payment } from '../entities/payment.entity';

/** The idempotency key and the (always empty) FX columns stay internal. */
export function toPaymentResponse(
  payment: Payment,
  invoiceNumber: string,
): PaymentResponse {
  return {
    id: payment.id,
    contractId: payment.contractId,
    invoiceId: payment.invoiceId,
    invoiceNumber,
    paymentReference: payment.paymentReference,
    sequence: payment.sequence,
    amountMinor: toIntegerString(payment.amountMinor),
    currencyCode: payment.currencyCode,
    paymentMethod: payment.paymentMethod,
    status: payment.status,
    paymentDate: toDateOnly(payment.paymentDate),
    externalReference: toNullableText(payment.externalReference),
    notes: toNullableText(payment.notes),
    recordedAt: toTimestamp(payment.recordedAt),
    recordedById: payment.recordedById,
    approvedAt: toNullableTimestamp(payment.approvedAt),
    approvedById: toNullableText(payment.approvedById),
    rejectedAt: toNullableTimestamp(payment.rejectedAt),
    rejectedById: toNullableText(payment.rejectedById),
    rejectionReason: toNullableText(payment.rejectionReason),
    cancelledAt: toNullableTimestamp(payment.cancelledAt),
    cancelledById: toNullableText(payment.cancelledById),
    receiptConfirmedAt: toNullableTimestamp(payment.receiptConfirmedAt),
    receiptConfirmedById: toNullableText(payment.receiptConfirmedById),
    createdAt: toTimestamp(payment.createdAt),
    updatedAt: toTimestamp(payment.updatedAt),
  };
}
