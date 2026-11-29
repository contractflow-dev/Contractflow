import {
  EInvoiceStatus,
  EPaymentMethod,
  EPaymentStatus,
  OPEN_PAYMENT_STATUSES,
  type RecordPaymentRequest,
} from "@contractflow/contracts-schema";
import type { StatusTone } from "@/components/status-badge/status-badge";
import { parseDecimalToMinor } from "@/lib/format";
import type { Payment } from "@/services/paymentsApi";
import type { FinancePermissions } from "./invoice-rules";

export const PAYMENT_STATUS: Record<
  EPaymentStatus,
  { label: string; tone: StatusTone }
> = {
  [EPaymentStatus.PENDING_APPROVAL]: {
    label: "Awaiting approval",
    tone: "warning",
  },
  [EPaymentStatus.APPROVED]: { label: "Awaiting receipt", tone: "info" },
  [EPaymentStatus.REJECTED]: { label: "Rejected", tone: "danger" },
  [EPaymentStatus.CANCELLED]: { label: "Cancelled", tone: "inactive" },
  [EPaymentStatus.RECEIVED]: { label: "Received", tone: "success" },
};

export const PAYMENT_METHOD: Record<EPaymentMethod, string> = {
  [EPaymentMethod.BANK_TRANSFER]: "Bank transfer",
  [EPaymentMethod.CHEQUE]: "Cheque",
  [EPaymentMethod.CASH]: "Cash",
  [EPaymentMethod.CARD]: "Card",
  [EPaymentMethod.MOBILE_MONEY]: "Mobile money",
  [EPaymentMethod.LETTER_OF_CREDIT]: "Letter of credit",
  [EPaymentMethod.ADVANCE]: "Advance",
  [EPaymentMethod.ESCROW]: "Escrow",
  [EPaymentMethod.OTHER]: "Other",
};

/** What happens next to a payment, in words. */
export function paymentNextStep(
  payment: Pick<Payment, "status">,
  sides: { issuer: string; payer: string },
): string {
  switch (payment.status) {
    case EPaymentStatus.PENDING_APPROVAL:
      return `A Finance Director of the ${sides.payer} approves or rejects it`;
    case EPaymentStatus.APPROVED:
      return `The ${sides.issuer} confirms receiving it`;
    case EPaymentStatus.RECEIVED:
      return "Nothing: it counts towards the invoice";
    default:
      return "Nothing";
  }
}

/** The buttons a payment offers the viewer. The API decides each again. */
export function paymentActions(
  payment: Pick<Payment, "status" | "recordedById">,
  permissions: FinancePermissions,
  viewerMembershipId: string | undefined,
) {
  const pending = payment.status === EPaymentStatus.PENDING_APPROVAL;
  const own =
    Boolean(viewerMembershipId) && payment.recordedById === viewerMembershipId;
  return {
    decide: pending && permissions.canDecidePayments && !own,
    cancel: pending && permissions.canRecordPayments && own,
    confirmReceipt:
      payment.status === EPaymentStatus.APPROVED &&
      permissions.canConfirmReceipt,
  };
}

/** What open payments leave of an invoice's net payable, never below zero. */
export function leftToPay(
  netPayableMinor: string,
  payments: ReadonlyArray<Pick<Payment, "status" | "amountMinor">>,
): bigint {
  const held = payments
    .filter(({ status }) => OPEN_PAYMENT_STATUSES.includes(status))
    .reduce((total, { amountMinor }) => total + BigInt(amountMinor), BigInt(0));
  const left = BigInt(netPayableMinor) - held;
  return left > BigInt(0) ? left : BigInt(0);
}

/** Whether an invoice can take another payment, by its status. */
export function isPayable(status: EInvoiceStatus): boolean {
  return (
    status === EInvoiceStatus.CERTIFIED ||
    status === EInvoiceStatus.PARTIALLY_PAID
  );
}

export interface PaymentFormValues {
  amount: string;
  paymentMethod: EPaymentMethod;
  paymentDate: string;
  externalReference: string;
  notes: string;
}

/** The request the form sends, or the errors to show. */
export function toPaymentRequest(
  values: PaymentFormValues,
  {
    invoiceId,
    currencyCode,
    left,
    today,
    issueDate,
    idempotencyKey,
  }: {
    invoiceId: string;
    currencyCode: string;
    left: bigint;
    today: string;
    issueDate: string | null;
    idempotencyKey: string;
  },
):
  | { request: RecordPaymentRequest; errors?: undefined }
  | { request?: undefined; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const amountMinor = values.amount.trim()
    ? parseDecimalToMinor(values.amount, currencyCode)
    : null;
  if (amountMinor === null || BigInt(amountMinor) <= BigInt(0))
    errors.amount = "Enter the amount paid, above zero.";
  else if (BigInt(amountMinor) > left)
    errors.amount = "That is more than is left to pay on this invoice.";
  if (!values.paymentDate) errors.paymentDate = "Enter the day it was paid.";
  else if (values.paymentDate > today)
    errors.paymentDate = "A payment date can't be in the future.";
  else if (issueDate && values.paymentDate < issueDate)
    errors.paymentDate =
      "A payment date can't be before the invoice was issued.";
  if (Object.keys(errors).length) return { errors };
  return {
    request: {
      invoiceId,
      amountMinor: amountMinor!,
      paymentMethod: values.paymentMethod,
      paymentDate: values.paymentDate,
      externalReference: values.externalReference.trim() || null,
      notes: values.notes.trim() || null,
      idempotencyKey,
    },
  };
}
