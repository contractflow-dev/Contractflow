import {
  EClientContractRole,
  EContractStatus,
  EDocumentCategory,
  EDocumentVisibility,
  EInvoiceStatus,
  EInvoiceType,
  EPartyType,
  type Contract,
  type CreateInvoiceRequest,
  type DocumentSummary,
} from "@contractflow/contracts-schema";
import type { StatusTone } from "@/components/status-badge/status-badge";
import {
  basisPointsToPercentInput,
  minorToDecimalInput,
  parseDecimalToMinor,
  parsePercentToBasisPoints,
} from "@/lib/format";
import type { BillableMilestone, InvoiceDetail } from "@/services/invoicesApi";

/** The two finance roles; either side holds them under the same names. */
const FINANCE_ROLES: readonly string[] = [
  EClientContractRole.FINANCE_OFFICER,
  EClientContractRole.FINANCE_DIRECTOR,
];

/** Invoices can be raised and decided on while the work is billable. */
const INVOICING_STATUSES: readonly EContractStatus[] = [
  EContractStatus.ACTIVE,
  EContractStatus.DEFECTS_LIABILITY,
  EContractStatus.COMPLETED,
];

export interface FinancePermissions {
  /** The contractor's Finance Officer or Director: drafts and submits. */
  isIssuer: boolean;
  /** The client's Finance Officer or Director: certifies or rejects. */
  isCertifier: boolean;
  /** Draft, change, submit and discard invoices now. */
  canIssue: boolean;
  /** Certify or reject submitted invoices now. */
  canCertify: boolean;
  /** Record payments against certified invoices (the client side). */
  canRecordPayments: boolean;
  /** Approve or reject payments: the client's Finance Director. */
  canDecidePayments: boolean;
  /** Confirm receiving approved payments (the contractor side). */
  canConfirmReceipt: boolean;
  /** Why the contract's status stops invoicing, or null. */
  statusNotice: string | null;
}

export function financePermissions({
  roles,
  partyType,
  contractStatus,
  archived,
}: {
  roles: readonly string[];
  partyType: EPartyType | `${EPartyType}`;
  contractStatus: EContractStatus | `${EContractStatus}`;
  archived: boolean;
}): FinancePermissions {
  const finance = roles.some((role) => FINANCE_ROLES.includes(role));
  const isIssuer = finance && partyType === EPartyType.AWARDED;
  const isCertifier = finance && partyType === EPartyType.AWARDING;
  const open =
    !archived && INVOICING_STATUSES.includes(contractStatus as EContractStatus);
  // Certified invoices can still be paid while the contract is suspended.
  const paying =
    open || (!archived && contractStatus === EContractStatus.SUSPENDED);
  return {
    isIssuer,
    isCertifier,
    canIssue: isIssuer && open,
    canCertify: isCertifier && open,
    canRecordPayments: isCertifier && paying,
    canDecidePayments:
      isCertifier &&
      paying &&
      roles.includes(EClientContractRole.FINANCE_DIRECTOR),
    canConfirmReceipt: isIssuer && paying,
    statusNotice: archived
      ? "This contract is archived: its invoices can be read but not changed."
      : open
        ? null
        : contractStatus === EContractStatus.DRAFT
          ? "This contract is still a draft: invoices can be raised once it is active."
          : "This contract is suspended: invoices can't be raised, certified or rejected until it resumes. Certified invoices can still be paid.",
  };
}

/** What each side is called: a subcontract's client is the main contractor. */
export function financeSides(contract: Pick<Contract, "parentContractId">): {
  issuer: string;
  payer: string;
} {
  return contract.parentContractId
    ? { issuer: "subcontractor", payer: "main contractor" }
    : { issuer: "contractor", payer: "client" };
}

export const INVOICE_STATUS: Record<
  EInvoiceStatus,
  { label: string; tone: StatusTone }
> = {
  [EInvoiceStatus.DRAFT]: { label: "Draft", tone: "neutral" },
  [EInvoiceStatus.SUBMITTED]: {
    label: "Awaiting certification",
    tone: "warning",
  },
  [EInvoiceStatus.CERTIFIED]: { label: "Certified", tone: "success" },
  [EInvoiceStatus.REJECTED]: { label: "Rejected", tone: "danger" },
  [EInvoiceStatus.CANCELLED]: { label: "Cancelled", tone: "inactive" },
  [EInvoiceStatus.PARTIALLY_PAID]: { label: "Partly paid", tone: "info" },
  [EInvoiceStatus.PAID]: { label: "Paid", tone: "success" },
};

export const INVOICE_TYPE: Partial<Record<EInvoiceType, string>> = {
  [EInvoiceType.INTERIM]: "Interim",
  [EInvoiceType.FINAL]: "Final",
};

export function invoiceTypeLabel(type: EInvoiceType): string {
  return INVOICE_TYPE[type] ?? "Other";
}

/** What happens next to an invoice, in words. */
export function invoiceNextStep(
  invoice: Pick<InvoiceDetail, "status"> & {
    resubmittedBy?: InvoiceDetail["resubmittedBy"];
  },
  sides: { issuer: string; payer: string },
): string {
  switch (invoice.status) {
    case EInvoiceStatus.DRAFT:
      return `Submit it to the ${sides.payer}`;
    case EInvoiceStatus.SUBMITTED:
      return `The ${sides.payer}'s finance team certifies or rejects it`;
    case EInvoiceStatus.CERTIFIED:
      return "Payment";
    case EInvoiceStatus.PARTIALLY_PAID:
      return "The rest of the payment";
    case EInvoiceStatus.REJECTED:
      return invoice.resubmittedBy
        ? `Resubmitted as ${invoice.resubmittedBy.invoiceNumber}`
        : `The ${sides.issuer} can resubmit it as a new invoice`;
    case EInvoiceStatus.PAID:
      return "Nothing: it is paid";
    default:
      return "Nothing";
  }
}

/** The buttons an invoice's page offers. The API decides each again. */
export function invoiceActions(
  invoice: Pick<InvoiceDetail, "status" | "resubmittedBy">,
  permissions: FinancePermissions,
) {
  const draft = invoice.status === EInvoiceStatus.DRAFT;
  return {
    edit: permissions.canIssue && draft,
    submit: permissions.canIssue && draft,
    discard: permissions.canIssue && draft,
    decide:
      permissions.canCertify && invoice.status === EInvoiceStatus.SUBMITTED,
    resubmit:
      permissions.canIssue &&
      invoice.status === EInvoiceStatus.REJECTED &&
      !invoice.resubmittedBy,
  };
}

const ATTACHMENT_CATEGORIES: readonly EDocumentCategory[] = [
  EDocumentCategory.INVOICE,
  EDocumentCategory.CERTIFICATE,
  EDocumentCategory.REPORT,
  EDocumentCategory.OTHER,
];

/** A document the API accepts on an invoice: the company's own, shared. */
export function isInvoiceAttachment(
  document: DocumentSummary,
  companyId: string,
): boolean {
  return (
    document.ownerCompanyId === companyId &&
    document.visibility === EDocumentVisibility.PUBLIC &&
    ATTACHMENT_CATEGORIES.includes(document.category) &&
    document.currentVersion !== null
  );
}

export interface InvoiceFormValues {
  invoiceType: EInvoiceType.INTERIM | EInvoiceType.FINAL;
  periodStart: string;
  periodEnd: string;
  vatRate: string;
  withholdingRate: string;
  /** Milestone id to the amount typed; only checked milestones are here. */
  lines: Record<string, string>;
  attachments: string[];
}

export function emptyInvoiceValues(): InvoiceFormValues {
  return {
    invoiceType: EInvoiceType.INTERIM,
    periodStart: "",
    periodEnd: "",
    vatRate: "0",
    withholdingRate: "0",
    lines: {},
    attachments: [],
  };
}

/** A draft as the form shows it, or a rejected invoice to resubmit. */
export function invoiceValues(
  invoice: InvoiceDetail,
  { resubmitting = false }: { resubmitting?: boolean } = {},
): InvoiceFormValues {
  return {
    invoiceType:
      invoice.invoiceType === EInvoiceType.FINAL
        ? EInvoiceType.FINAL
        : EInvoiceType.INTERIM,
    periodStart: invoice.periodStart,
    periodEnd: invoice.periodEnd,
    vatRate: basisPointsToPercentInput(invoice.vatRateBps),
    withholdingRate: basisPointsToPercentInput(invoice.withholdingTaxRateBps),
    lines: Object.fromEntries(
      invoice.lines.map((line) => [
        line.milestoneId,
        minorToDecimalInput(line.amountMinor, invoice.currencyCode) ?? "",
      ]),
    ),
    attachments: resubmitting
      ? []
      : invoice.attachments.map(({ documentId }) => documentId),
  };
}

/**
 * The request the form sends, or the errors to show. Line amounts must be
 * within what is left on each milestone; the API checks again under lock and
 * calculates the deductions and taxes.
 */
export function toInvoiceRequest(
  values: InvoiceFormValues,
  currencyCode: string,
  /** Drafts don't count against what is left: only billed invoices do. */
  billable: readonly BillableMilestone[],
):
  | { request: CreateInvoiceRequest; errors?: undefined }
  | { request?: undefined; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  if (!values.periodStart) errors.periodStart = "Enter the first day billed.";
  if (!values.periodEnd) errors.periodEnd = "Enter the last day billed.";
  if (
    values.periodStart &&
    values.periodEnd &&
    values.periodEnd < values.periodStart
  ) {
    errors.periodEnd = "The period must end on or after its first day.";
  }
  const vatRateBps = parsePercentToBasisPoints(values.vatRate || "0");
  if (vatRateBps === null) errors.vatRate = "Enter a rate from 0 to 100%.";
  const withholdingTaxRateBps = parsePercentToBasisPoints(
    values.withholdingRate || "0",
  );
  if (withholdingTaxRateBps === null)
    errors.withholdingRate = "Enter a rate from 0 to 100%.";

  const lines: CreateInvoiceRequest["lines"] = [];
  for (const [milestoneId, text] of Object.entries(values.lines)) {
    const milestone = billable.find(
      (entry) => entry.milestoneId === milestoneId,
    );
    const amountMinor = text.trim()
      ? parseDecimalToMinor(text, currencyCode)
      : null;
    if (amountMinor === null || BigInt(amountMinor) <= BigInt(0)) {
      errors[`line-${milestoneId}`] = "Enter an amount above zero.";
      continue;
    }
    if (BigInt(amountMinor) > BigInt(milestone?.billableMinor ?? "0")) {
      errors[`line-${milestoneId}`] =
        "That is more than is left to invoice on this milestone.";
      continue;
    }
    lines.push({ milestoneId, amountMinor });
  }
  if (!Object.keys(values.lines).length)
    errors.lines = "Choose at least one approved milestone to invoice.";

  if (Object.keys(errors).length) return { errors };
  return {
    request: {
      invoiceType: values.invoiceType,
      periodStart: values.periodStart,
      periodEnd: values.periodEnd,
      vatRateBps: vatRateBps!,
      withholdingTaxRateBps: withholdingTaxRateBps!,
      lines,
      attachments: values.attachments.map((documentId) => ({ documentId })),
    },
  };
}

/** The sum of the lines typed so far, in minor units, ignoring bad ones. */
export function typedGross(
  values: Pick<InvoiceFormValues, "lines">,
  currencyCode: string,
): bigint {
  let total = BigInt(0);
  for (const text of Object.values(values.lines)) {
    const minor = text.trim() ? parseDecimalToMinor(text, currencyCode) : null;
    if (minor) total += BigInt(minor);
  }
  return total;
}

/** What every Finance workspace screen needs. */
export interface FinanceContext {
  companyId: string;
  contractId: string;
  contract: Contract;
  permissions: FinancePermissions;
  /** The viewer's company membership, which `recordedById` names. */
  viewerMembershipId?: string;
}
