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
  EInvoiceStatus,
  EPartyType,
  EPaymentMethod,
  EPaymentStatus,
} from "@contractflow/contracts-schema";
import type { InvoiceDetail } from "@/services/invoicesApi";
import type { Payment } from "@/services/paymentsApi";
import { contract, loaded, mutation, page } from "../project/project-fixtures";
import { FinancePayments, InvoicePayments } from "./finance-payments";
import { financePermissions, type FinanceContext } from "./invoice-rules";

vi.setConfig({ testTimeout: 20_000 });

const mocks = vi.hoisted(() => ({
  payments: vi.fn(),
  act: vi.fn(),
  record: vi.fn(),
}));

vi.mock("@/services/paymentsApi", () => ({
  useGetPaymentsQuery: mocks.payments,
  useActOnPaymentMutation: () => mutation(mocks.act),
  useRecordPaymentMutation: () => mutation(mocks.record),
}));
vi.mock("@/lib/notify", () => ({
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
}));

function finance(
  role: "officer" | "director" | "contractor",
  viewerMembershipId = "member-me",
): FinanceContext {
  return {
    companyId: "company-1",
    contractId: "contract-1",
    contract: { ...contract, parentContractId: null, timezone: "UTC" },
    viewerMembershipId,
    permissions: financePermissions({
      roles: [
        role === "contractor"
          ? EContractorContractRole.FINANCE_OFFICER
          : role === "director"
            ? EClientContractRole.FINANCE_DIRECTOR
            : EClientContractRole.FINANCE_OFFICER,
      ],
      partyType:
        role === "contractor" ? EPartyType.AWARDED : EPartyType.AWARDING,
      contractStatus: contract.status,
      archived: false,
    }),
  };
}

function payment(overrides: Partial<Payment> = {}): Payment {
  return {
    id: "01J000000000000000000PAY01",
    contractId: "contract-1",
    invoiceId: "01J000000000000000000INV01",
    invoiceNumber: "INV-001",
    paymentReference: "PAY-001",
    sequence: 1,
    amountMinor: "1375000",
    currencyCode: "NGN",
    paymentMethod: EPaymentMethod.BANK_TRANSFER,
    status: EPaymentStatus.PENDING_APPROVAL,
    paymentDate: "2027-02-10",
    externalReference: "TRX-1",
    notes: null,
    recordedAt: "2027-02-10T09:00:00.000Z",
    recordedById: "member-officer",
    approvedAt: null,
    approvedById: null,
    rejectedAt: null,
    rejectedById: null,
    rejectionReason: null,
    cancelledAt: null,
    cancelledById: null,
    receiptConfirmedAt: null,
    receiptConfirmedById: null,
    createdAt: "2027-02-10T09:00:00.000Z",
    updatedAt: "2027-02-10T09:00:00.000Z",
    ...overrides,
  } as Payment;
}

const invoice = {
  id: "01J000000000000000000INV01",
  invoiceNumber: "INV-001",
  status: EInvoiceStatus.CERTIFIED,
  currencyCode: "NGN",
  netPayableMinor: "4375000",
  amountPaidMinor: "0",
  // Before today, so the form's default payment date is valid.
  issueDate: "2026-01-01",
} as InvoiceDetail;

beforeEach(() => {
  mocks.payments.mockReturnValue(loaded(page([payment()])));
  mocks.act.mockReset().mockResolvedValue({ data: payment() });
  mocks.record.mockReset().mockResolvedValue({ data: payment() });
});
afterEach(cleanup);

describe("InvoicePayments", () => {
  it("lets the client record a payment for what is left", async () => {
    const user = userEvent.setup({ delay: null });
    render(<InvoicePayments finance={finance("officer")} invoice={invoice} />);
    await user.click(screen.getByRole("button", { name: "Record a payment" }));
    const form = screen.getByRole("form", {
      name: "Record a payment for INV-001",
    });
    // 4,375,000 net less the pending 1,375,000.
    expect(
      (within(form).getByLabelText(/Amount/) as HTMLInputElement).value,
    ).toBe("30,000.00");
    await user.click(
      within(form).getByRole("button", { name: "Record payment" }),
    );
    await waitFor(() => expect(mocks.record).toHaveBeenCalled());
    expect(mocks.record.mock.calls[0][0].body).toMatchObject({
      invoiceId: invoice.id,
      amountMinor: "3000000",
      paymentMethod: EPaymentMethod.BANK_TRANSFER,
    });
    expect(mocks.record.mock.calls[0][0].body.idempotencyKey).toBeTruthy();
  });

  it("offers recording to the client only", () => {
    render(
      <InvoicePayments finance={finance("contractor")} invoice={invoice} />,
    );
    expect(
      screen.queryByRole("button", { name: "Record a payment" }),
    ).toBeNull();
  });
});

describe("FinancePayments", () => {
  it("lets another Finance Director approve, but not the recorder", async () => {
    const user = userEvent.setup({ delay: null });
    render(<FinancePayments finance={finance("director")} />);
    await user.click(screen.getByRole("button", { name: "Approve PAY-001" }));
    const dialog = screen.getByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Approve" }));
    await waitFor(() =>
      expect(mocks.act).toHaveBeenCalledWith({
        companyId: "company-1",
        contractId: "contract-1",
        paymentId: payment().id,
        step: "approve",
      }),
    );
    cleanup();

    render(<FinancePayments finance={finance("director", "member-officer")} />);
    expect(
      screen.queryByRole("button", { name: "Approve PAY-001" }),
    ).toBeNull();
    expect(screen.getByRole("button", { name: "Cancel PAY-001" })).toBeTruthy();
  });

  it("asks for a reason to reject", async () => {
    const user = userEvent.setup({ delay: null });
    render(<FinancePayments finance={finance("director")} />);
    await user.click(screen.getByRole("button", { name: "Reject PAY-001" }));
    const dialog = screen.getByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Reject" }));
    expect(within(dialog).getByText("This is required.")).toBeTruthy();
    await user.type(
      within(dialog).getByLabelText(/Reason for rejection/),
      "Wrong account.",
    );
    await user.click(within(dialog).getByRole("button", { name: "Reject" }));
    await waitFor(() =>
      expect(mocks.act).toHaveBeenCalledWith(
        expect.objectContaining({ step: "reject", reason: "Wrong account." }),
      ),
    );
  });

  it("lets the contractor confirm receiving an approved payment", async () => {
    mocks.payments.mockReturnValue(
      loaded(page([payment({ status: EPaymentStatus.APPROVED })])),
    );
    const user = userEvent.setup({ delay: null });
    render(<FinancePayments finance={finance("contractor")} />);
    expect(screen.getByText("Awaiting receipt")).toBeTruthy();
    await user.click(
      screen.getByRole("button", { name: "Confirm receipt of PAY-001" }),
    );
    const dialog = screen.getByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Confirm receipt" }),
    );
    await waitFor(() =>
      expect(mocks.act).toHaveBeenCalledWith(
        expect.objectContaining({ step: "confirm-receipt" }),
      ),
    );
  });
});
