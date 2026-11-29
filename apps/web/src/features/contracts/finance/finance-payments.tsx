"use client";

import Link from "next/link";
import { useId, useState, type FormEvent } from "react";
import { RiAddLine } from "@remixicon/react";
import { EPaymentMethod, EPaymentStatus } from "@contractflow/contracts-schema";
import { Alert, AlertDescription } from "@workspace/ui/components/alert";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@workspace/ui/components/native-select";
import {
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@workspace/ui/components/sheet";
import { Textarea } from "@workspace/ui/components/textarea";
import { ConfirmDialog } from "@/components/confirm-dialog/confirm-dialog";
import {
  DataTable,
  DataTableEmpty,
  type DataTableColumn,
} from "@/components/data-table/data-table";
import { DataTableFilters } from "@/components/data-table/data-table-filters";
import { DataTableToolbar } from "@/components/data-table/data-table-toolbar";
import { ListCard } from "@/components/data-table/list-card";
import {
  FormField,
  FormGrid,
  FormSection,
  RequiredFieldsNote,
} from "@/components/forms/form-field";
import { TONE_VARIANT } from "@/components/status-badge/status-badge";
import { useKeepPageInRange, usePagination } from "@/hooks/use-pagination";
import { getApiErrorMessage } from "@/lib/apiError";
import {
  formatCalendarDate,
  formatMoneyMinor,
  groupDecimalInput,
  minorToDecimalInput,
} from "@/lib/format";
import { notifySuccess } from "@/lib/notify";
import {
  useActOnPaymentMutation,
  useGetPaymentsQuery,
  useRecordPaymentMutation,
  type Payment,
} from "@/services/paymentsApi";
import type { InvoiceDetail } from "@/services/invoicesApi";
import { FormSheet, ProjectStatusNotice } from "../project/project-ui";
import { invoiceHref } from "./finance-invoices";
import { financeSides, type FinanceContext } from "./invoice-rules";
import {
  PAYMENT_METHOD,
  PAYMENT_STATUS,
  isPayable,
  leftToPay,
  paymentActions,
  paymentNextStep,
  toPaymentRequest,
  type PaymentFormValues,
} from "./payment-rules";

export function PaymentStatus({
  payment,
}: {
  payment: Pick<Payment, "status">;
}) {
  const { label, tone } = PAYMENT_STATUS[payment.status];
  return (
    <Badge variant={TONE_VARIANT[tone]} data-status={payment.status}>
      {label}
    </Badge>
  );
}

/** The contract's day, as the API judges payment dates. */
export function contractToday(timeZone: string | null | undefined): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone || undefined,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

/**
 * The contract's payments, newest first. The client sees every one; the
 * contractor sees them once approved.
 */
export function FinancePayments({ finance }: { finance: FinanceContext }) {
  const { permissions } = finance;
  const sides = financeSides(finance.contract);
  const [status, setStatus] = useState<EPaymentStatus | "">("");
  return (
    <div className="space-y-4">
      <ProjectStatusNotice notice={permissions.statusNotice} />
      <ListCard
        title="Payments"
        description={`The ${sides.payer} records payments against certified invoices; a Finance Director approves each, and the ${sides.issuer} confirms receiving it. Only received payments count as paid.`}
      >
        <PaymentTable
          finance={finance}
          status={status}
          onStatusChange={setStatus}
          showInvoice
        />
      </ListCard>
    </div>
  );
}

/** One invoice's payments, with recording when it can take another. */
export function InvoicePayments({
  finance,
  invoice,
}: {
  finance: FinanceContext;
  invoice: InvoiceDetail;
}) {
  const { companyId, contractId, permissions } = finance;
  const sides = financeSides(finance.contract);
  const [recording, setRecording] = useState(false);
  // Every payment of the invoice, to work out what is left to pay.
  const all = useGetPaymentsQuery({
    companyId,
    contractId,
    invoiceId: invoice.id,
    page: 1,
    limit: 100,
  });
  const left = leftToPay(invoice.netPayableMinor, all.currentData?.data ?? []);
  const canRecord =
    permissions.canRecordPayments &&
    isPayable(invoice.status) &&
    Boolean(all.currentData) &&
    left > BigInt(0);
  if (!isPayable(invoice.status) && invoice.amountPaidMinor === "0") {
    return null;
  }
  return (
    <>
      <ListCard
        id="payments"
        title="Payments"
        description={
          isPayable(invoice.status)
            ? `${formatMoneyMinor(invoice.amountPaidMinor, invoice.currencyCode)} received of ${formatMoneyMinor(invoice.netPayableMinor, invoice.currencyCode)}.${permissions.isCertifier ? ` ${formatMoneyMinor(left.toString(), invoice.currencyCode)} is not yet covered by a payment.` : ""}`
            : `Paid in full: ${formatMoneyMinor(invoice.amountPaidMinor, invoice.currencyCode)}.`
        }
        action={
          canRecord ? (
            <Button type="button" onClick={() => setRecording(true)}>
              <RiAddLine aria-hidden="true" data-icon="inline-start" />
              Record a payment
            </Button>
          ) : null
        }
      >
        <PaymentTable
          finance={finance}
          invoiceId={invoice.id}
          emptyText={
            permissions.isCertifier
              ? "No payments recorded yet."
              : `The ${sides.payer}'s payments appear here once a Finance Director approves them.`
          }
        />
      </ListCard>
      <FormSheetForPayment
        finance={finance}
        invoice={invoice}
        left={left}
        open={recording}
        onClose={() => setRecording(false)}
      />
    </>
  );
}

function PaymentTable({
  finance,
  invoiceId,
  status = "",
  onStatusChange,
  showInvoice = false,
  emptyText,
}: {
  finance: FinanceContext;
  invoiceId?: string;
  status?: EPaymentStatus | "";
  onStatusChange?: (status: EPaymentStatus | "") => void;
  showInvoice?: boolean;
  emptyText?: string;
}) {
  const { companyId, contractId, permissions, viewerMembershipId } = finance;
  const sides = financeSides(finance.contract);
  const pagination = usePagination(20);
  const [step, setStep] = useState<{
    payment: Payment;
    kind: StepKind;
  } | null>(null);
  const payments = useGetPaymentsQuery({
    companyId,
    contractId,
    page: pagination.page,
    limit: pagination.limit,
    ...(invoiceId ? { invoiceId } : {}),
    ...(status ? { status } : {}),
  });
  useKeepPageInRange(payments.currentData?.meta, pagination.setPage);

  const columns: ReadonlyArray<DataTableColumn<Payment>> = [
    {
      id: "payment",
      header: "Payment",
      wrap: true,
      className: "min-w-36",
      cell: (payment) => (
        <>
          <span className="font-medium">{payment.paymentReference}</span>
          <span className="block text-xs text-muted-foreground">
            {PAYMENT_METHOD[payment.paymentMethod]}
            {payment.externalReference ? ` · ${payment.externalReference}` : ""}
          </span>
        </>
      ),
    },
    ...(showInvoice
      ? [
          {
            id: "invoice",
            header: "Invoice",
            cell: (payment: Payment) => (
              <Link
                href={`${invoiceHref(contractId, payment.invoiceId)}#payments`}
                className="text-primary underline-offset-4 hover:underline"
              >
                {payment.invoiceNumber}
              </Link>
            ),
          } satisfies DataTableColumn<Payment>,
        ]
      : []),
    {
      id: "status",
      header: "Status",
      wrap: true,
      cell: (payment) => (
        <div className="space-y-1">
          <PaymentStatus payment={payment} />
          <span className="block text-xs text-muted-foreground">
            {payment.status === EPaymentStatus.REJECTED &&
            payment.rejectionReason
              ? `Rejected: ${payment.rejectionReason}`
              : paymentNextStep(payment, sides)}
          </span>
        </div>
      ),
    },
    {
      id: "amount",
      header: "Amount",
      numeric: true,
      cell: (payment) =>
        formatMoneyMinor(payment.amountMinor, payment.currencyCode),
    },
    {
      id: "date",
      header: "Paid on",
      hideBelow: "md",
      cell: (payment) => formatCalendarDate(payment.paymentDate),
    },
  ];

  return (
    <>
      {onStatusChange ? (
        <DataTableToolbar>
          <DataTableFilters
            label="payments"
            fields={[
              {
                kind: "select",
                id: "status",
                group: "Payment",
                label: "Status",
                value: status,
                options: [
                  { value: "", label: "Any status" },
                  ...Object.values(EPaymentStatus).map((value) => ({
                    value,
                    label: PAYMENT_STATUS[value].label,
                  })),
                ],
              },
            ]}
            onApply={(next) => {
              onStatusChange(next.status as EPaymentStatus | "");
              pagination.resetPage();
            }}
          />
        </DataTableToolbar>
      ) : null}
      <DataTable
        label="Payments"
        columns={columns}
        rows={payments.currentData?.data ?? []}
        getRowKey={(payment) => payment.id}
        rowActions={(payment) => {
          const can = paymentActions(payment, permissions, viewerMembershipId);
          return (
            <div className="flex flex-wrap justify-end gap-2">
              {can.decide ? (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setStep({ payment, kind: "reject" })}
                  >
                    Reject
                    <span className="sr-only"> {payment.paymentReference}</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setStep({ payment, kind: "approve" })}
                  >
                    Approve
                    <span className="sr-only"> {payment.paymentReference}</span>
                  </Button>
                </>
              ) : null}
              {can.cancel ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setStep({ payment, kind: "cancel" })}
                >
                  Cancel
                  <span className="sr-only"> {payment.paymentReference}</span>
                </Button>
              ) : null}
              {can.confirmReceipt ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setStep({ payment, kind: "confirm-receipt" })}
                >
                  Confirm receipt
                  <span className="sr-only">
                    {" "}
                    of {payment.paymentReference}
                  </span>
                </Button>
              ) : null}
            </div>
          );
        }}
        isLoading={payments.isLoading}
        loadingLabel="Loading payments…"
        error={
          payments.error
            ? getApiErrorMessage(payments.error, "Unable to load the payments.")
            : null
        }
        onRetry={() => void payments.refetch()}
        empty={
          <DataTableEmpty
            title={status ? "No payments match" : "No payments yet"}
            description={
              status
                ? undefined
                : (emptyText ??
                  (permissions.isCertifier
                    ? "Record payments from a certified invoice's page."
                    : `The ${sides.payer}'s payments appear here once a Finance Director approves them.`))
            }
          />
        }
        pagination={
          payments.currentData
            ? {
                meta: payments.currentData.meta,
                itemLabel: "payments",
                isFetching: payments.isFetching,
                onPageChange: pagination.setPage,
                onPageSizeChange: pagination.setLimit,
              }
            : undefined
        }
      />
      {step ? (
        <PaymentStepDialog
          key={`${step.payment.id}-${step.kind}`}
          finance={finance}
          payment={step.payment}
          kind={step.kind}
          onClose={() => setStep(null)}
        />
      ) : null}
    </>
  );
}

type StepKind = "approve" | "reject" | "cancel" | "confirm-receipt";

const STEP_TEXT: Record<
  StepKind,
  {
    title: string;
    label: string;
    done: string;
    reason: boolean;
    description: (sides: { issuer: string; payer: string }) => string;
  }
> = {
  approve: {
    title: "Approve this payment?",
    label: "Approve",
    done: "Payment approved",
    reason: false,
    description: (sides) =>
      `The ${sides.issuer} then sees it and confirms receiving it. It counts as paid once they do.`,
  },
  reject: {
    title: "Reject this payment?",
    label: "Reject",
    done: "Payment rejected",
    reason: true,
    description: () =>
      "The recorder sees your reason. Its amount is free to be paid by another payment.",
  },
  cancel: {
    title: "Cancel this payment?",
    label: "Cancel payment",
    done: "Payment cancelled",
    reason: false,
    description: () =>
      "It stays on record as cancelled, and its amount is free to be paid by another payment.",
  },
  "confirm-receipt": {
    title: "Confirm you received this payment?",
    label: "Confirm receipt",
    done: "Receipt confirmed",
    reason: false,
    description: (sides) =>
      `It then counts towards the invoice's amount paid, for you and the ${sides.payer}. This can't be undone.`,
  },
};

function PaymentStepDialog({
  finance,
  payment,
  kind,
  onClose,
}: {
  finance: FinanceContext;
  payment: Payment;
  kind: StepKind;
  onClose: () => void;
}) {
  const text = STEP_TEXT[kind];
  const sides = financeSides(finance.contract);
  const [act, state] = useActOnPaymentMutation();
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    if (text.reason && !reason.trim()) {
      setMissing(true);
      return;
    }
    const result = await act({
      companyId: finance.companyId,
      contractId: finance.contractId,
      paymentId: payment.id,
      step: kind,
      ...(text.reason ? { reason: reason.trim() } : {}),
    });
    if ("error" in result) {
      setError(getApiErrorMessage(result.error, "That couldn't be done."));
      return;
    }
    notifySuccess(text.done, payment.paymentReference);
    onClose();
  }

  return (
    <ConfirmDialog
      open
      title={`${payment.paymentReference}: ${text.title}`}
      description={`${formatMoneyMinor(payment.amountMinor, payment.currencyCode)} against ${payment.invoiceNumber}. ${text.description(sides)}`}
      confirmLabel={text.label}
      pendingLabel="Saving…"
      isPending={state.isLoading}
      destructive={kind === "reject" || kind === "cancel"}
      error={error}
      onConfirm={() => void confirm()}
      onCancel={onClose}
    >
      {text.reason ? (
        <FormField
          id={`payment-${payment.id}-reason`}
          label="Reason for rejection"
          required
          error={missing ? "This is required." : undefined}
        >
          {(control) => (
            <Textarea
              {...control}
              rows={3}
              maxLength={2000}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setMissing(false);
              }}
            />
          )}
        </FormField>
      ) : null}
    </ConfirmDialog>
  );
}

function FormSheetForPayment({
  finance,
  invoice,
  left,
  open,
  onClose,
}: {
  finance: FinanceContext;
  invoice: InvoiceDetail;
  left: bigint;
  open: boolean;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <FormSheet open={open} busy={busy} onClose={onClose}>
      <PaymentForm
        finance={finance}
        invoice={invoice}
        left={left}
        onBusyChange={setBusy}
        onDone={onClose}
      />
    </FormSheet>
  );
}

/**
 * Recording a payment: the client's finance role. It waits for a Finance
 * Director's approval. The idempotency key is made once per form, so a retry
 * of the same submission can't record it twice.
 */
function PaymentForm({
  finance,
  invoice,
  left,
  onBusyChange,
  onDone,
}: {
  finance: FinanceContext;
  invoice: InvoiceDetail;
  left: bigint;
  onBusyChange: (busy: boolean) => void;
  onDone: () => void;
}) {
  const id = useId();
  const currency = invoice.currencyCode;
  const today = contractToday(finance.contract.timezone);
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [values, setValues] = useState<PaymentFormValues>(() => ({
    amount: minorToDecimalInput(left.toString(), currency) ?? "",
    paymentMethod: EPaymentMethod.BANK_TRANSFER,
    paymentDate: today,
    externalReference: "",
    notes: "",
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [record, state] = useRecordPaymentMutation();

  function set<K extends keyof PaymentFormValues>(
    key: K,
    value: PaymentFormValues[K],
  ) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const built = toPaymentRequest(values, {
      invoiceId: invoice.id,
      currencyCode: currency,
      left,
      today,
      issueDate: invoice.issueDate,
      idempotencyKey,
    });
    if (built.errors) {
      setErrors(built.errors);
      return;
    }
    setErrors({});
    onBusyChange(true);
    const result = await record({
      companyId: finance.companyId,
      contractId: finance.contractId,
      body: built.request,
    });
    onBusyChange(false);
    if ("data" in result && result.data) {
      notifySuccess("Payment recorded", result.data.paymentReference);
      onDone();
    }
  }

  const title = `Record a payment for ${invoice.invoiceNumber}`;
  return (
    <form
      onSubmit={submit}
      noValidate
      className="flex min-h-full flex-col"
      aria-label={title}
    >
      <SheetHeader className="border-b">
        <SheetTitle>{title}</SheetTitle>
        <SheetDescription>
          {formatMoneyMinor(left.toString(), currency)} is not yet covered by a
          payment. A Finance Director other than you approves it before the{" "}
          {financeSides(finance.contract).issuer} sees it.
        </SheetDescription>
      </SheetHeader>
      <div className="flex-1 space-y-6 p-4">
        <RequiredFieldsNote />
        {state.error ? (
          <Alert variant="destructive">
            <AlertDescription>
              {getApiErrorMessage(
                state.error,
                "The payment couldn't be recorded.",
              )}
            </AlertDescription>
          </Alert>
        ) : null}
        <FormSection legend="The payment">
          <FormGrid columns={2}>
            <FormField
              id={`${id}-amount`}
              label={`Amount (${currency})`}
              required
              error={errors.amount}
            >
              {(control) => (
                <Input
                  {...control}
                  inputMode="decimal"
                  value={values.amount}
                  onChange={(event) => set("amount", event.target.value)}
                  onBlur={(event) =>
                    set("amount", groupDecimalInput(event.target.value))
                  }
                />
              )}
            </FormField>
            <FormField
              id={`${id}-date`}
              label="Paid on"
              required
              error={errors.paymentDate}
            >
              {(control) => (
                <Input
                  {...control}
                  type="date"
                  max={today}
                  value={values.paymentDate}
                  onChange={(event) => set("paymentDate", event.target.value)}
                />
              )}
            </FormField>
            <FormField id={`${id}-method`} label="Method" required>
              {(control) => (
                <NativeSelect
                  {...control}
                  className="w-full"
                  value={values.paymentMethod}
                  onChange={(event) =>
                    set("paymentMethod", event.target.value as EPaymentMethod)
                  }
                >
                  {Object.values(EPaymentMethod).map((method) => (
                    <NativeSelectOption key={method} value={method}>
                      {PAYMENT_METHOD[method]}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              )}
            </FormField>
            <FormField
              id={`${id}-reference`}
              label="Bank or cheque reference"
              optional
            >
              {(control) => (
                <Input
                  {...control}
                  maxLength={100}
                  value={values.externalReference}
                  onChange={(event) =>
                    set("externalReference", event.target.value)
                  }
                />
              )}
            </FormField>
          </FormGrid>
          <FormField id={`${id}-notes`} label="Notes" optional>
            {(control) => (
              <Textarea
                {...control}
                rows={3}
                maxLength={2000}
                value={values.notes}
                onChange={(event) => set("notes", event.target.value)}
              />
            )}
          </FormField>
        </FormSection>
      </div>
      <SheetFooter className="sticky bottom-0 flex-row justify-end gap-2 border-t bg-popover">
        <Button
          type="button"
          variant="outline"
          onClick={onDone}
          disabled={state.isLoading}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={state.isLoading}>
          {state.isLoading ? "Saving…" : "Record payment"}
        </Button>
      </SheetFooter>
    </form>
  );
}
