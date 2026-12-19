"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  RiArrowLeftLine,
  RiDownloadLine,
  RiFileTextLine,
} from "@remixicon/react";
import {
  EInvoiceAdjustmentType,
  EInvoiceStatus,
} from "@contractflow/contracts-schema";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@workspace/ui/components/alert";
import { Button } from "@workspace/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";
import { Skeleton } from "@workspace/ui/components/skeleton";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table";
import { Textarea } from "@workspace/ui/components/textarea";
import { ListFrame, ListItem } from "@/components/data-table/data-list";
import { ConfirmDialog } from "@/components/confirm-dialog/confirm-dialog";
import { FormField } from "@/components/forms/form-field";
import { useUserTimeZone } from "@/hooks/use-user-time-zone";
import { getApiErrorMessage, getApiErrorStatus } from "@/lib/apiError";
import {
  formatBasisPoints,
  formatCalendarDate,
  formatDateTime,
  formatMoneyMinor,
} from "@/lib/format";
import { notifyError, notifySuccess } from "@/lib/notify";
import { useCreateDocumentDownloadUrlMutation } from "@/services/documentsApi";
import {
  useCertifyInvoiceMutation,
  useDiscardInvoiceMutation,
  useGetInvoiceQuery,
  useRejectInvoiceMutation,
  useSubmitInvoiceMutation,
  type InvoiceDetail as InvoiceRecord,
} from "@/services/invoicesApi";
import { contractWorkspaceHref } from "../contract-workspaces";
import {
  DayRange,
  Detail,
  Prose,
  ProjectStatusNotice,
} from "../project/project-ui";
import { InvoiceStatus, invoiceHref } from "./finance-invoices";
import { InvoicePayments } from "./finance-payments";
import { InvoiceSheet } from "./invoice-form";
import {
  FINANCE_SIDES,
  invoiceActions,
  invoiceNextStep,
  invoiceTypeLabel,
  type FinanceContext,
} from "./invoice-rules";

type Step = "submit" | "discard" | "certify" | "reject";

export const ADJUSTMENT_LABEL: Partial<Record<EInvoiceAdjustmentType, string>> =
  {
    [EInvoiceAdjustmentType.RETENTION]: "Retention",
    [EInvoiceAdjustmentType.ADVANCE_PAYMENT]: "Advance recovery",
    [EInvoiceAdjustmentType.VAT]: "VAT",
    [EInvoiceAdjustmentType.WITHHOLDING_TAX]: "Withholding tax",
  };

/**
 * One invoice in the Finance workspace: its lines, the deductions and taxes
 * the API calculated, its record, and the actions the viewer's role allows.
 */
export function InvoiceDetail({
  finance,
  invoiceId,
}: {
  finance: FinanceContext;
  invoiceId: string;
}) {
  const { companyId, contractId, contract, permissions } = finance;
  const scope = { companyId, contractId, invoiceId };
  const router = useRouter();
  const sides = FINANCE_SIDES;
  const timeZone = useUserTimeZone();
  const query = useGetInvoiceQuery(scope);
  const [download, downloadState] = useCreateDocumentDownloadUrlMutation();
  const [submitInvoice] = useSubmitInvoiceMutation();
  const [discardInvoice] = useDiscardInvoiceMutation();
  const [certifyInvoice] = useCertifyInvoiceMutation();
  const [rejectInvoice] = useRejectInvoiceMutation();
  const [editing, setEditing] = useState(false);
  const [resubmitting, setResubmitting] = useState(false);
  const [step, setStep] = useState<Step | null>(null);
  const back = contractWorkspaceHref(contractId, "finance", "invoices");
  const invoice = query.currentData;

  if (query.isLoading) {
    return (
      <div role="status" aria-label="Loading invoice" className="space-y-4">
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (query.error || !invoice) {
    const missing = getApiErrorStatus(query.error) === 404;
    return (
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>
              {missing
                ? "Invoice was not found"
                : "The invoice could not be loaded"}
            </h2>
          </CardTitle>
          <CardDescription>
            {missing
              ? "It may belong to another contract, or it is another company's draft."
              : getApiErrorMessage(query.error, "Try again in a moment.")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link
            href={back}
            className="text-sm text-primary underline-offset-4 hover:underline"
          >
            Back to invoices
          </Link>
        </CardContent>
      </Card>
    );
  }

  const can = invoiceActions(invoice, permissions);
  const money = (amount: string) =>
    formatMoneyMinor(amount, invoice.currencyCode);

  async function downloadAttachment(attachment: {
    documentId: string;
    documentVersionId: string;
  }) {
    try {
      const { url } = await download({
        companyId,
        contractId,
        documentId: attachment.documentId,
        versionId: attachment.documentVersionId,
      }).unwrap();
      window.location.assign(url);
    } catch (error) {
      notifyError(error, "The file couldn't be downloaded.", "Download failed");
    }
  }

  async function run(kind: Step, text: string): Promise<string | null> {
    const result =
      kind === "submit"
        ? await submitInvoice(scope)
        : kind === "discard"
          ? await discardInvoice(scope)
          : kind === "certify"
            ? await certifyInvoice({ ...scope, note: text || null })
            : await rejectInvoice({ ...scope, reason: text });
    if ("error" in result)
      return getApiErrorMessage(result.error, "That couldn't be done.");
    notifySuccess(STEP_TEXT[kind].done, invoice!.invoiceNumber);
    setStep(null);
    if (kind === "discard") router.push(back);
    return null;
  }

  return (
    <div className="space-y-4">
      <Link
        href={back}
        className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"
      >
        <RiArrowLeftLine aria-hidden="true" className="size-4" />
        All invoices
      </Link>
      <ProjectStatusNotice notice={permissions.statusNotice} />

      <Card>
        <CardHeader className="gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <p className="text-sm text-muted-foreground">
                {invoiceTypeLabel(invoice.invoiceType)} invoice ·{" "}
                <DayRange from={invoice.periodStart} to={invoice.periodEnd} />
              </p>
              <CardTitle>
                <h2 className="type-section-title">{invoice.invoiceNumber}</h2>
              </CardTitle>
              <div className="flex flex-wrap items-center gap-2">
                <InvoiceStatus invoice={invoice} />
                <span className="text-xs text-muted-foreground">
                  Next: {invoiceNextStep(invoice, sides)}
                </span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {can.discard ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setStep("discard")}
                >
                  Discard draft
                </Button>
              ) : null}
              {can.edit ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditing(true)}
                >
                  Edit draft
                </Button>
              ) : null}
              {can.submit ? (
                <Button type="button" onClick={() => setStep("submit")}>
                  Submit to the {sides.payer}
                </Button>
              ) : null}
              {can.decide ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setStep("reject")}
                  >
                    Reject
                  </Button>
                  <Button type="button" onClick={() => setStep("certify")}>
                    Certify
                  </Button>
                </>
              ) : null}
              {can.resubmit ? (
                <Button type="button" onClick={() => setResubmitting(true)}>
                  Resubmit as a new invoice
                </Button>
              ) : null}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p>
            <span className="text-muted-foreground">Net payable </span>
            <span className="font-medium tabular-nums">
              {money(invoice.netPayableMinor)}
            </span>
            {invoice.dueDate
              ? ` · due ${formatCalendarDate(invoice.dueDate)}`
              : " · due date set on submission"}
          </p>
          {invoice.warnings.map((warning) => (
            <Alert key={warning}>
              <AlertDescription>{warning}</AlertDescription>
            </Alert>
          ))}
          {invoice.status === EInvoiceStatus.REJECTED ? (
            <Alert variant="destructive">
              <AlertTitle>Rejected</AlertTitle>
              <AlertDescription className="whitespace-pre-line">
                {invoice.rejectionReason}
              </AlertDescription>
            </Alert>
          ) : null}
          {invoice.resubmittedBy ? (
            <p>
              Resubmitted as{" "}
              <Link
                href={invoiceHref(contractId, invoice.resubmittedBy.id)}
                className="text-primary underline-offset-4 hover:underline"
              >
                {invoice.resubmittedBy.invoiceNumber}
              </Link>
              .
            </p>
          ) : null}
          {invoice.resubmits ? (
            <p>
              Resubmits{" "}
              <Link
                href={invoiceHref(contractId, invoice.resubmits.id)}
                className="text-primary underline-offset-4 hover:underline"
              >
                {invoice.resubmits.invoiceNumber}
              </Link>
              {invoice.resubmits.rejectionReason
                ? `, rejected: ${invoice.resubmits.rejectionReason}`
                : ""}
            </p>
          ) : null}
        </CardContent>
      </Card>

      <InvoiceAmounts invoice={invoice} />
      <InvoicePayments finance={finance} invoice={invoice} />

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Record</h2>
          </CardTitle>
          <CardDescription>
            Once submitted, an invoice can&apos;t change. A rejected invoice
            stays on file and is resubmitted as a new one.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Detail label="Issued">
              {invoice.issueDate
                ? formatCalendarDate(invoice.issueDate)
                : "Not yet"}
            </Detail>
            <Detail label="Due">
              {invoice.dueDate
                ? `${formatCalendarDate(invoice.dueDate)} (${contract.paymentTermsDays} days)`
                : "Not yet"}
            </Detail>
            <Detail label="Submitted">
              {invoice.submittedAt
                ? formatDateTime(invoice.submittedAt, { timeZone })
                : "Not yet"}
            </Detail>
            {invoice.certifiedAt ? (
              <Detail label="Certified">
                {formatDateTime(invoice.certifiedAt, { timeZone })}
              </Detail>
            ) : null}
            {invoice.certifiedAt ? (
              <Detail label="Certification note" className="sm:col-span-2">
                <Prose text={invoice.certificationNote} />
              </Detail>
            ) : null}
            {invoice.rejectedAt ? (
              <Detail label="Rejected">
                {formatDateTime(invoice.rejectedAt, { timeZone })}
              </Detail>
            ) : null}
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Supporting documents</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {invoice.attachments.length ? (
            <ListFrame>
              {invoice.attachments.map((attachment) => (
                <ListItem
                  key={attachment.id}
                  icon={<RiFileTextLine aria-hidden="true" />}
                  title={attachment.title}
                  meta={
                    <>
                      {attachment.fileName} · version {attachment.versionNumber}
                      {attachment.caption ? ` · ${attachment.caption}` : ""}
                    </>
                  }
                  actions={
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={downloadState.isLoading}
                      onClick={() => void downloadAttachment(attachment)}
                    >
                      <RiDownloadLine
                        aria-hidden="true"
                        data-icon="inline-start"
                      />
                      Download
                    </Button>
                  }
                />
              ))}
            </ListFrame>
          ) : (
            <p className="text-sm text-muted-foreground">None attached.</p>
          )}
        </CardContent>
      </Card>

      <InvoiceSheet
        finance={finance}
        open={editing}
        invoice={invoice}
        onClose={() => setEditing(false)}
      />
      <InvoiceSheet
        finance={finance}
        open={resubmitting}
        invoice={null}
        resubmits={invoice}
        onClose={() => setResubmitting(false)}
        onSaved={(saved) => router.push(invoiceHref(contractId, saved.id))}
      />
      {step ? (
        <InvoiceStepDialog
          key={step}
          invoice={invoice}
          step={step}
          sides={sides}
          onConfirm={(text) => run(step, text)}
          onCancel={() => setStep(null)}
        />
      ) : null}
    </div>
  );
}

/** The lines, the API's deductions and taxes, and the net payable. */
export function InvoiceAmounts({ invoice }: { invoice: InvoiceRecord }) {
  const money = (amount: string) =>
    formatMoneyMinor(amount, invoice.currencyCode);
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Amounts</h2>
        </CardTitle>
        <CardDescription>
          Retention and advance recovery follow the contract&apos;s terms; VAT
          and withholding tax use the rates on the invoice.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableCaption className="sr-only">
            Lines, deductions and taxes of {invoice.invoiceNumber}
          </TableCaption>
          <TableHeader className="sr-only">
            <TableRow>
              <TableHead scope="col">Item</TableHead>
              <TableHead scope="col">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {invoice.lines.map((line) => (
              <TableRow key={line.id}>
                <TableHead
                  scope="row"
                  className="h-auto bg-transparent text-sm whitespace-normal font-normal"
                >
                  {line.milestoneTitle}
                  {line.description &&
                  line.description !== line.milestoneTitle ? (
                    <span className="block text-xs text-muted-foreground">
                      {line.description}
                    </span>
                  ) : null}
                </TableHead>
                <TableCell className="text-end tabular-nums">
                  {money(line.amountMinor)}
                </TableCell>
              </TableRow>
            ))}
            <TableRow>
              <TableHead
                scope="row"
                className="h-auto bg-transparent text-sm whitespace-normal font-medium"
              >
                Gross
              </TableHead>
              <TableCell className="text-end font-medium tabular-nums">
                {money(invoice.grossAmountMinor)}
              </TableCell>
            </TableRow>
            {invoice.adjustments.map((adjustment) => (
              <TableRow key={adjustment.id}>
                <TableHead
                  scope="row"
                  className="h-auto bg-transparent text-sm whitespace-normal font-normal text-muted-foreground"
                >
                  {ADJUSTMENT_LABEL[adjustment.adjustmentType] ??
                    adjustment.description}{" "}
                  ({formatBasisPoints(adjustment.rateBps)} of{" "}
                  {money(adjustment.baseAmountMinor)})
                </TableHead>
                <TableCell className="text-end tabular-nums">
                  {BigInt(adjustment.amountMinor) < BigInt(0) ? "−" : "+"}
                  {money(
                    (BigInt(adjustment.amountMinor) < BigInt(0)
                      ? -BigInt(adjustment.amountMinor)
                      : BigInt(adjustment.amountMinor)
                    ).toString(),
                  )}
                </TableCell>
              </TableRow>
            ))}
            <TableRow>
              <TableHead
                scope="row"
                className="h-auto bg-transparent text-sm whitespace-normal font-semibold"
              >
                Net payable
              </TableHead>
              <TableCell className="text-end font-semibold tabular-nums">
                {money(invoice.netPayableMinor)}
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

const STEP_TEXT: Record<
  Step,
  {
    title: string;
    label: string;
    reason: { label: string; required: boolean } | null;
    done: string;
    description: (sides: { issuer: string; payer: string }) => string;
  }
> = {
  submit: {
    title: "Submit for certification?",
    label: "Submit",
    reason: null,
    done: "Invoice submitted",
    description: (sides) =>
      `The ${sides.payer}'s finance team can then see it. It is issued today, falls due after the contract's payment terms, and can't change afterwards.`,
  },
  discard: {
    title: "Discard this draft?",
    label: "Discard",
    reason: null,
    done: "Draft discarded",
    description: () => "The draft is deleted. Nothing else changes.",
  },
  certify: {
    title: "Certify this invoice?",
    label: "Certify",
    reason: { label: "Note", required: false },
    done: "Invoice certified",
    description: (sides) =>
      `You confirm the work and amounts are due to the ${sides.issuer}. The invoice then waits for payment.`,
  },
  reject: {
    title: "Reject this invoice?",
    label: "Reject",
    reason: { label: "Reason for rejection", required: true },
    done: "Invoice rejected",
    description: (sides) =>
      `The ${sides.issuer} sees your reason and can resubmit it as a new invoice. Its amounts become billable again.`,
  },
};

function InvoiceStepDialog({
  invoice,
  step,
  sides,
  onConfirm,
  onCancel,
}: {
  invoice: InvoiceRecord;
  step: Step;
  sides: { issuer: string; payer: string };
  /** Resolves to an error to show, or null when done. */
  onConfirm: (text: string) => Promise<string | null>;
  onCancel: () => void;
}) {
  const text = STEP_TEXT[step];
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    if (text.reason?.required && !reason.trim()) {
      setMissing(true);
      return;
    }
    setPending(true);
    setError(await onConfirm(reason.trim()));
    setPending(false);
  }

  return (
    <ConfirmDialog
      open
      title={`${invoice.invoiceNumber}: ${text.title}`}
      description={text.description(sides)}
      confirmLabel={text.label}
      pendingLabel="Saving…"
      isPending={pending}
      destructive={step === "reject" || step === "discard"}
      error={error}
      onConfirm={() => void confirm()}
      onCancel={onCancel}
    >
      {text.reason ? (
        <FormField
          id={`invoice-${invoice.id}-${step}-reason`}
          label={text.reason.label}
          required={text.reason.required}
          optional={!text.reason.required}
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
