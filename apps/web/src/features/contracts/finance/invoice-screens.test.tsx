// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  EClientContractRole,
  EContractorContractRole,
  EInvoiceAdjustmentType,
  EInvoiceStatus,
  EInvoiceType,
  EPartyType,
} from "@contractflow/contracts-schema";
import { formatMoneyMinor } from "@/lib/format";
import type { InvoiceDetail as InvoiceRecord } from "@/services/invoicesApi";
import { contract, loaded, mutation, page } from "../project/project-fixtures";
import { FinanceInvoices } from "./finance-invoices";
import { FinanceSummaryCard } from "./finance-summary";
import { InvoiceDetail } from "./invoice-detail";
import { financePermissions, type FinanceContext } from "./invoice-rules";

vi.setConfig({ testTimeout: 20_000 });

const mocks = vi.hoisted(() => ({
  invoice: vi.fn(),
  invoices: vi.fn(),
  submit: vi.fn(),
  certify: vi.fn(),
  reject: vi.fn(),
  push: vi.fn(),
  payments: vi.fn(),
  act: vi.fn(),
  record: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock("@/services/invoicesApi", () => ({
  useGetInvoiceQuery: mocks.invoice,
  useGetInvoicesQuery: mocks.invoices,
  useGetBillableMilestonesQuery: () => loaded([]),
  useGetFinanceSummaryQuery: () =>
    loaded({
      currencyCode: "NGN",
      originalValueMinor: "100000000",
      currentValueMinor: "100000000",
      billedMinor: "5000000",
      certifiedMinor: "5000000",
      paidMinor: "0",
      retentionHeldMinor: "250000",
      retentionReleaseDate: "2028-12-31",
      advanceTotalMinor: "10000000",
      advanceRecoveredMinor: "500000",
      awaitingCertification: 2,
      paymentsAwaitingApproval: 1,
      paymentsAwaitingReceipt: 0,
    }),
  useSubmitInvoiceMutation: () => mutation(mocks.submit),
  useDiscardInvoiceMutation: () => mutation(vi.fn()),
  useCertifyInvoiceMutation: () => mutation(mocks.certify),
  useRejectInvoiceMutation: () => mutation(mocks.reject),
  useCreateInvoiceMutation: () => mutation(vi.fn()),
  useUpdateInvoiceMutation: () => mutation(vi.fn()),
}));
vi.mock("@/services/paymentsApi", () => ({
  useGetPaymentsQuery: mocks.payments,
  useActOnPaymentMutation: () => mutation(mocks.act),
  useRecordPaymentMutation: () => mutation(mocks.record),
}));
vi.mock("@/services/documentsApi", () => ({
  useCreateDocumentDownloadUrlMutation: () => mutation(vi.fn()),
  useGetContractDocumentsQuery: () => loaded(page([])),
}));
vi.mock("@/hooks/use-user-time-zone", () => ({ useUserTimeZone: () => "UTC" }));
vi.mock("@/lib/notify", () => ({
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
}));

const ID = "01J000000000000000000INV01";
// As the viewer's locale writes naira amounts.
const naira = (minor: string) =>
  formatMoneyMinor(minor, "NGN").replace(/\s+/g, " ");

function finance(side: "issuer" | "certifier"): FinanceContext {
  return {
    companyId: "company-1",
    contractId: "contract-1",
    contract: {
      ...contract,
      parentContractId: null,
      paymentTermsDays: 30,
      retentionRateBps: 500,
      advancePaymentRateBps: 1000,
    },
    permissions: financePermissions({
      roles:
        side === "issuer"
          ? [EContractorContractRole.FINANCE_OFFICER]
          : [EClientContractRole.FINANCE_OFFICER],
      partyType: side === "issuer" ? EPartyType.AWARDED : EPartyType.AWARDING,
      contractStatus: contract.status,
      archived: false,
    }),
  };
}

function invoice(overrides: Partial<InvoiceRecord> = {}): InvoiceRecord {
  return {
    id: ID,
    contractId: "contract-1",
    issuedByPartyId: "party-contractor",
    billedToPartyId: "party-client",
    invoiceNumber: "INV-001",
    sequence: 1,
    invoiceType: EInvoiceType.INTERIM,
    status: EInvoiceStatus.SUBMITTED,
    issueDate: "2027-02-01",
    dueDate: "2027-03-03",
    periodStart: "2027-01-01",
    periodEnd: "2027-01-31",
    currencyCode: "NGN",
    grossAmountMinor: "5000000",
    adjustmentsTotalMinor: "-625000",
    netPayableMinor: "4375000",
    amountPaidMinor: "0",
    vatRateBps: 750,
    withholdingTaxRateBps: 500,
    resubmitsInvoiceId: null,
    createdById: "member-finance",
    submittedAt: "2027-02-01T09:00:00.000Z",
    submittedById: "member-finance",
    certifiedAt: null,
    certifiedById: null,
    certificationNote: null,
    rejectedAt: null,
    rejectedById: null,
    rejectionReason: null,
    createdAt: "2027-01-31T09:00:00.000Z",
    updatedAt: "2027-02-01T09:00:00.000Z",
    lines: [
      {
        id: "line-1",
        lineNumber: 1,
        milestoneId: "m1",
        milestoneTitle: "Foundations",
        description: "Foundations",
        amountMinor: "5000000",
      },
    ],
    adjustments: [
      {
        id: "adj-1",
        adjustmentType: EInvoiceAdjustmentType.RETENTION,
        description: "Retention",
        rateBps: 500,
        baseAmountMinor: "5000000",
        amountMinor: "-250000",
      },
      {
        id: "adj-2",
        adjustmentType: EInvoiceAdjustmentType.VAT,
        description: "VAT",
        rateBps: 750,
        baseAmountMinor: "5000000",
        amountMinor: "375000",
      },
    ],
    attachments: [],
    warnings: [],
    resubmits: null,
    resubmittedBy: null,
    ...overrides,
  } as InvoiceRecord;
}

beforeEach(() => {
  mocks.certify.mockReset().mockResolvedValue({ data: invoice() });
  mocks.reject.mockReset().mockResolvedValue({ data: invoice() });
  mocks.submit.mockReset().mockResolvedValue({ data: invoice() });
  mocks.invoices.mockReturnValue(loaded(page([])));
  mocks.payments.mockReturnValue(loaded(page([])));
});
afterEach(cleanup);

describe("InvoiceDetail", () => {
  it("shows the lines, the API's deductions and taxes, and the net", () => {
    mocks.invoice.mockReturnValue(loaded(invoice()));
    render(<InvoiceDetail finance={finance("certifier")} invoiceId={ID} />);
    expect(screen.getByRole("heading", { name: "INV-001" })).toBeTruthy();
    expect(screen.getByText("Awaiting certification")).toBeTruthy();
    const amounts = screen.getByRole("table");
    expect(within(amounts).getByText("Foundations")).toBeTruthy();
    expect(within(amounts).getByText(/Retention \(5%/)).toBeTruthy();
    expect(within(amounts).getByText(`−${naira("250000")}`)).toBeTruthy();
    expect(within(amounts).getByText(`+${naira("375000")}`)).toBeTruthy();
    expect(within(amounts).getByText(naira("4375000"))).toBeTruthy();
  });

  it("lets the client's finance role reject, with a required reason", async () => {
    mocks.invoice.mockReturnValue(loaded(invoice()));
    const user = userEvent.setup({ delay: null });
    render(<InvoiceDetail finance={finance("certifier")} invoiceId={ID} />);
    expect(screen.getByRole("button", { name: "Certify" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Reject" }));
    const dialog = screen.getByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Reject" }));
    expect(within(dialog).getByText("This is required.")).toBeTruthy();
    expect(mocks.reject).not.toHaveBeenCalled();
    await user.type(
      within(dialog).getByLabelText(/Reason for rejection/),
      "Wrong period.",
    );
    await user.click(within(dialog).getByRole("button", { name: "Reject" }));
    await waitFor(() =>
      expect(mocks.reject).toHaveBeenCalledWith({
        companyId: "company-1",
        contractId: "contract-1",
        invoiceId: ID,
        reason: "Wrong period.",
      }),
    );
  });

  it("certifies with an optional note", async () => {
    mocks.invoice.mockReturnValue(loaded(invoice()));
    const user = userEvent.setup({ delay: null });
    render(<InvoiceDetail finance={finance("certifier")} invoiceId={ID} />);
    await user.click(screen.getByRole("button", { name: "Certify" }));
    const dialog = screen.getByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Certify" }));
    await waitFor(() =>
      expect(mocks.certify).toHaveBeenCalledWith({
        companyId: "company-1",
        contractId: "contract-1",
        invoiceId: ID,
        note: null,
      }),
    );
  });

  it("gives the contractor no decision, but the submit step on a draft", async () => {
    mocks.invoice.mockReturnValue(loaded(invoice()));
    render(<InvoiceDetail finance={finance("issuer")} invoiceId={ID} />);
    expect(screen.queryByRole("button", { name: "Certify" })).toBeNull();
    cleanup();

    mocks.invoice.mockReturnValue(
      loaded(
        invoice({
          status: EInvoiceStatus.DRAFT,
          issueDate: null,
          dueDate: null,
          submittedAt: null,
          submittedById: null,
        }),
      ),
    );
    const user = userEvent.setup({ delay: null });
    render(<InvoiceDetail finance={finance("issuer")} invoiceId={ID} />);
    expect(screen.getByText(/due date set on submission/)).toBeTruthy();
    await user.click(
      screen.getByRole("button", { name: "Submit to the client" }),
    );
    const dialog = screen.getByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(mocks.submit).toHaveBeenCalled());
  });

  it("shows why an invoice was rejected and offers to resubmit it", () => {
    mocks.invoice.mockReturnValue(
      loaded(
        invoice({
          status: EInvoiceStatus.REJECTED,
          rejectedAt: "2027-02-03T09:00:00.000Z",
          rejectedById: "member-client",
          rejectionReason: "Wrong period.",
        }),
      ),
    );
    render(<InvoiceDetail finance={finance("issuer")} invoiceId={ID} />);
    expect(screen.getByText("Wrong period.")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Resubmit as a new invoice" }),
    ).toBeTruthy();
  });
});

describe("FinanceInvoices", () => {
  it("offers drafting to the contractor's finance role only", () => {
    render(<FinanceInvoices finance={finance("issuer")} />);
    expect(
      screen.getByRole("button", { name: "Draft an invoice" }),
    ).toBeTruthy();
    cleanup();
    render(<FinanceInvoices finance={finance("certifier")} />);
    expect(
      screen.queryByRole("button", { name: "Draft an invoice" }),
    ).toBeNull();
    expect(
      screen.getByText(/The contractor's finance team raises invoices/),
    ).toBeTruthy();
  });

  it("lists invoices with their status and net payable", () => {
    mocks.invoices.mockReturnValue(loaded(page([invoice()])));
    render(<FinanceInvoices finance={finance("certifier")} />);
    expect(screen.getByRole("link", { name: "INV-001" })).toBeTruthy();
    expect(screen.getAllByText(naira("4375000")).length).toBeGreaterThan(0);
  });
});

describe("FinanceSummaryCard", () => {
  it("shows the financial position from the API", () => {
    render(<FinanceSummaryCard finance={finance("certifier")} />);
    expect(screen.getByText(naira("250000"))).toBeTruthy();
    expect(screen.getByText(`of ${naira("10000000")}`)).toBeTruthy();
    expect(
      screen.getByRole("link", { name: /2 invoices awaiting certification/ }),
    ).toBeTruthy();
  });
});
