"use client";

import Link from "next/link";
import { useId, useState, type FormEvent } from "react";
import { EInvoiceType } from "@contractflow/contracts-schema";
import { Alert, AlertDescription } from "@workspace/ui/components/alert";
import { Button } from "@workspace/ui/components/button";
import { Checkbox } from "@workspace/ui/components/checkbox";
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
import { Skeleton } from "@workspace/ui/components/skeleton";
import {
  FormField,
  FormGrid,
  FormSection,
  RequiredFieldsNote,
} from "@/components/forms/form-field";
import { getApiErrorMessage } from "@/lib/apiError";
import {
  formatBasisPoints,
  formatMoneyMinor,
  groupDecimalInput,
  minorToDecimalInput,
} from "@/lib/format";
import { notifySuccess } from "@/lib/notify";
import { useGetContractDocumentsQuery } from "@/services/documentsApi";
import {
  useCreateInvoiceMutation,
  useGetBillableMilestonesQuery,
  useUpdateInvoiceMutation,
  type InvoiceDetail,
} from "@/services/invoicesApi";
import { contractSectionHref } from "../contract-sections";
import { DOCUMENT_CATEGORY_LABELS } from "../document-files";
import { FormSheet } from "../project/project-ui";
import {
  emptyInvoiceValues,
  financeSides,
  invoiceValues,
  isInvoiceAttachment,
  toInvoiceRequest,
  typedGross,
  type FinanceContext,
  type InvoiceFormValues,
} from "./invoice-rules";

/**
 * Drafting or changing an invoice: the contractor's finance role. Saved as a
 * draft only their company sees; it is submitted from its page. With
 * `resubmits`, the new invoice replaces that rejected one.
 */
export function InvoiceSheet({
  finance,
  open,
  invoice,
  resubmits,
  onClose,
  onSaved,
}: {
  finance: FinanceContext;
  open: boolean;
  /** The draft to change; null drafts a new invoice. */
  invoice: InvoiceDetail | null;
  /** A rejected invoice the new one resubmits. */
  resubmits?: InvoiceDetail;
  onClose: () => void;
  onSaved?: (invoice: InvoiceDetail) => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <FormSheet open={open} busy={busy} onClose={onClose}>
      <InvoiceForm
        finance={finance}
        invoice={invoice}
        resubmits={resubmits}
        onBusyChange={setBusy}
        onDone={(saved) => {
          if (saved) onSaved?.(saved);
          onClose();
        }}
      />
    </FormSheet>
  );
}

function InvoiceForm({
  finance,
  invoice,
  resubmits,
  onBusyChange,
  onDone,
}: {
  finance: FinanceContext;
  invoice: InvoiceDetail | null;
  resubmits?: InvoiceDetail;
  onBusyChange: (busy: boolean) => void;
  onDone: (saved: InvoiceDetail | null) => void;
}) {
  const id = useId();
  const { companyId, contractId, contract } = finance;
  const currency = contract.currencyCode;
  const sides = financeSides(contract);
  const [values, setValues] = useState<InvoiceFormValues>(() =>
    invoice
      ? invoiceValues(invoice)
      : resubmits
        ? invoiceValues(resubmits, { resubmitting: true })
        : emptyInvoiceValues(),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [create, createState] = useCreateInvoiceMutation();
  const [update, updateState] = useUpdateInvoiceMutation();
  const state = invoice ? updateState : createState;
  const billable = useGetBillableMilestonesQuery({ companyId, contractId });
  const documents = useGetContractDocumentsQuery({
    companyId,
    contractId,
    page: 1,
    limit: 100,
  });
  const milestones = billable.currentData ?? [];
  const eligible = (documents.currentData?.data ?? []).filter((document) =>
    isInvoiceAttachment(document, companyId),
  );

  function set<K extends keyof InvoiceFormValues>(
    key: K,
    value: InvoiceFormValues[K],
  ) {
    setValues((current) => ({ ...current, [key]: value }));
  }
  function setLine(milestoneId: string, text: string | null) {
    setValues((current) => {
      const lines = { ...current.lines };
      if (text === null) delete lines[milestoneId];
      else lines[milestoneId] = text;
      return { ...current, lines };
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const built = toInvoiceRequest(values, currency, milestones);
    if (built.errors) {
      setErrors(built.errors);
      return;
    }
    setErrors({});
    onBusyChange(true);
    const result = invoice
      ? await update({
          companyId,
          contractId,
          invoiceId: invoice.id,
          body: built.request,
        })
      : await create({
          companyId,
          contractId,
          body: {
            ...built.request,
            ...(resubmits ? { resubmitsInvoiceId: resubmits.id } : {}),
          },
        });
    onBusyChange(false);
    if ("data" in result && result.data) {
      notifySuccess(
        invoice ? "Invoice saved" : "Invoice drafted",
        result.data.invoiceNumber,
      );
      onDone(result.data);
    }
  }

  const title = invoice
    ? `Change ${invoice.invoiceNumber}`
    : resubmits
      ? `Resubmit ${resubmits.invoiceNumber}`
      : "Draft an invoice";
  const gross = typedGross(values, currency);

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
          Saved as a draft that only your company sees. Submit it from its page
          when it is ready for the {sides.payer}. Its issue and due dates are
          set when you submit it.
        </SheetDescription>
      </SheetHeader>
      <div className="flex-1 space-y-6 p-4">
        <RequiredFieldsNote />
        {state.error ? (
          <Alert variant="destructive">
            <AlertDescription>
              {getApiErrorMessage(
                state.error,
                "The invoice couldn't be saved.",
              )}
            </AlertDescription>
          </Alert>
        ) : null}
        {resubmits?.rejectionReason ? (
          <Alert>
            <AlertDescription className="whitespace-pre-line">
              {resubmits.invoiceNumber} was rejected:{" "}
              {resubmits.rejectionReason}
            </AlertDescription>
          </Alert>
        ) : null}

        <FormSection legend="The invoice">
          <FormGrid columns={2}>
            <FormField id={`${id}-type`} label="Type" required>
              {(control) => (
                <NativeSelect
                  {...control}
                  className="w-full"
                  value={values.invoiceType}
                  onChange={(event) =>
                    set(
                      "invoiceType",
                      event.target.value as InvoiceFormValues["invoiceType"],
                    )
                  }
                >
                  <NativeSelectOption value={EInvoiceType.INTERIM}>
                    Interim
                  </NativeSelectOption>
                  <NativeSelectOption value={EInvoiceType.FINAL}>
                    Final
                  </NativeSelectOption>
                </NativeSelect>
              )}
            </FormField>
            <div aria-hidden="true" className="hidden sm:block" />
            <FormField
              id={`${id}-start`}
              label="Period from"
              required
              error={errors.periodStart}
            >
              {(control) => (
                <Input
                  {...control}
                  type="date"
                  value={values.periodStart}
                  onChange={(event) => set("periodStart", event.target.value)}
                />
              )}
            </FormField>
            <FormField
              id={`${id}-end`}
              label="Period to"
              required
              error={errors.periodEnd}
            >
              {(control) => (
                <Input
                  {...control}
                  type="date"
                  value={values.periodEnd}
                  onChange={(event) => set("periodEnd", event.target.value)}
                />
              )}
            </FormField>
          </FormGrid>
        </FormSection>

        <FormSection
          legend="Approved work"
          description="Payment milestones the client has approved, with what is left to invoice on each. Amounts on submitted, certified and paid invoices are already counted."
        >
          {billable.isLoading ? (
            <div
              role="status"
              aria-label="Loading milestones"
              className="space-y-2"
            >
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          ) : billable.error ? (
            <Alert variant="destructive">
              <AlertDescription>
                {getApiErrorMessage(
                  billable.error,
                  "The approved milestones couldn't be loaded.",
                )}
              </AlertDescription>
            </Alert>
          ) : milestones.length ? (
            <ul className="space-y-2" aria-label="Approved payment milestones">
              {milestones.map((milestone) => {
                const checkbox = `${id}-line-${milestone.milestoneId}`;
                const on = milestone.milestoneId in values.lines;
                const nothingLeft =
                  BigInt(milestone.billableMinor) === BigInt(0);
                const error = errors[`line-${milestone.milestoneId}`];
                return (
                  <li
                    key={milestone.milestoneId}
                    className="space-y-3 rounded-xl border p-3"
                  >
                    <label
                      htmlFor={checkbox}
                      className="flex items-start gap-3 text-sm"
                    >
                      <Checkbox
                        id={checkbox}
                        checked={on}
                        disabled={nothingLeft && !on}
                        onCheckedChange={(checked) =>
                          setLine(
                            milestone.milestoneId,
                            checked === true
                              ? (minorToDecimalInput(
                                  milestone.billableMinor,
                                  currency,
                                ) ?? "")
                              : null,
                          )
                        }
                      />
                      <span className="min-w-0">
                        <span className="block font-medium break-words">
                          {milestone.title}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {milestone.stageName
                            ? `${milestone.stageName} · `
                            : ""}
                          {formatBasisPoints(milestone.approvedBps)} approved of{" "}
                          {formatMoneyMinor(milestone.amountMinor, currency)} ·{" "}
                          {nothingLeft
                            ? "fully invoiced"
                            : `${formatMoneyMinor(milestone.billableMinor, currency)} left`}
                        </span>
                      </span>
                    </label>
                    {on ? (
                      <FormField
                        id={`${checkbox}-amount`}
                        label={`Amount for ${milestone.title}`}
                        required
                        error={error}
                      >
                        {(control) => (
                          <Input
                            {...control}
                            inputMode="decimal"
                            value={values.lines[milestone.milestoneId]}
                            onChange={(event) =>
                              setLine(milestone.milestoneId, event.target.value)
                            }
                            onBlur={(event) =>
                              setLine(
                                milestone.milestoneId,
                                groupDecimalInput(event.target.value),
                              )
                            }
                          />
                        )}
                      </FormField>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              No payment milestone has approved work yet. Once the client
              approves a payment milestone, it can be invoiced here.
            </p>
          )}
          {errors.lines ? (
            <p className="text-sm text-destructive" role="alert">
              {errors.lines}
            </p>
          ) : null}
        </FormSection>

        <FormSection
          legend="Taxes"
          description={`Retention (${formatBasisPoints(contract.retentionRateBps ?? 0)}) and advance recovery (${formatBasisPoints(contract.advancePaymentRateBps ?? 0)}) come from the contract and are calculated when you save.`}
        >
          <FormGrid columns={2}>
            <FormField
              id={`${id}-vat`}
              label="VAT rate (%)"
              error={errors.vatRate}
            >
              {(control) => (
                <Input
                  {...control}
                  inputMode="decimal"
                  value={values.vatRate}
                  onChange={(event) => set("vatRate", event.target.value)}
                />
              )}
            </FormField>
            <FormField
              id={`${id}-wht`}
              label="Withholding tax rate (%)"
              error={errors.withholdingRate}
            >
              {(control) => (
                <Input
                  {...control}
                  inputMode="decimal"
                  value={values.withholdingRate}
                  onChange={(event) =>
                    set("withholdingRate", event.target.value)
                  }
                />
              )}
            </FormField>
          </FormGrid>
        </FormSection>

        <FormSection
          legend="Supporting documents"
          description="Invoices, certificates, reports and other documents your company uploaded to this contract and shared with all parties."
        >
          {eligible.length ? (
            <ul className="space-y-2" aria-label="Documents you can attach">
              {eligible.map((document) => {
                const checkbox = `${id}-doc-${document.id}`;
                const on = values.attachments.includes(document.id);
                return (
                  <li key={document.id} className="rounded-xl border p-3">
                    <label
                      htmlFor={checkbox}
                      className="flex items-start gap-3 text-sm"
                    >
                      <Checkbox
                        id={checkbox}
                        checked={on}
                        onCheckedChange={(checked) =>
                          set(
                            "attachments",
                            checked === true
                              ? [...values.attachments, document.id]
                              : values.attachments.filter(
                                  (other) => other !== document.id,
                                ),
                          )
                        }
                      />
                      <span className="min-w-0">
                        <span className="block font-medium break-words">
                          {document.title}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {DOCUMENT_CATEGORY_LABELS[document.category]} ·{" "}
                          {document.currentVersion?.fileName}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              No documents to attach yet. Upload them in the contract&apos;s{" "}
              <Link
                href={contractSectionHref(contractId, "documents")}
                className="text-primary underline-offset-4 hover:underline"
              >
                Documents
              </Link>{" "}
              section.
            </p>
          )}
        </FormSection>
      </div>
      <SheetFooter className="sticky bottom-0 flex-row flex-wrap items-center justify-end gap-2 border-t bg-popover">
        <p className="mr-auto text-sm" aria-live="polite">
          <span className="text-muted-foreground">Gross </span>
          <span className="font-medium tabular-nums">
            {formatMoneyMinor(gross.toString(), currency)}
          </span>
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={() => onDone(null)}
          disabled={state.isLoading}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={state.isLoading}>
          {state.isLoading
            ? "Saving…"
            : invoice
              ? "Save changes"
              : "Save draft"}
        </Button>
      </SheetFooter>
    </form>
  );
}
