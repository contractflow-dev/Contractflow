import type {
  ECurrencyCode,
  Payment as PaymentResponse,
} from '@contractflow/contracts-schema';
import {
  toDateOnly,
  toIntegerString,
  toNullable,
  toNullableIntegerString,
  toNullableText,
  toNullableTimestamp,
  toTimestamp,
} from '../../../common/dto/response-values';
import type { Payment } from '../entities/payment.entity';

export function toPaymentResponse(payment: Payment): PaymentResponse {
  return {
    id: payment.id,
    contractId: payment.contractId,
    invoiceId: payment.invoiceId,
    paymentReference: payment.paymentReference,
    amountMinor: toIntegerString(payment.amountMinor),
    currencyCode: payment.currencyCode,
    invoiceAmountMinor: toIntegerString(payment.invoiceAmountMinor),
    // The entity types these char(3) columns as plain strings.
    invoiceCurrencyCode: payment.invoiceCurrencyCode as ECurrencyCode,
    fxBaseCurrencyCode: toNullable(
      payment.fxBaseCurrencyCode as ECurrencyCode | '',
    ),
    fxRateMicro: toNullableIntegerString(payment.fxRateMicro),
    fxRateSource: toNullableText(payment.fxRateSource),
    fxRateAt: toNullableTimestamp(payment.fxRateAt),
    paymentMethod: payment.paymentMethod,
    status: payment.status,
    paymentDate: toDateOnly(payment.paymentDate),
    externalReference: payment.externalReference,
    recordedAt: toTimestamp(payment.recordedAt),
    recordedById: payment.recordedById,
    approvedAt: toNullableTimestamp(payment.approvedAt),
    approvedById: toNullableText(payment.approvedById),
    receiptConfirmedAt: toNullableTimestamp(payment.receiptConfirmedAt),
    receiptConfirmedById: toNullableText(payment.receiptConfirmedById),
    notes: payment.notes,
    createdAt: toTimestamp(payment.createdAt),
    updatedAt: toTimestamp(payment.updatedAt),
  };
}
