import { describe, expect, it } from "vitest";
import {
  EClientContractRole,
  EContractStatus,
  EContractorContractRole,
  EInvoiceStatus,
  EPartyType,
  EPaymentMethod,
  EPaymentStatus,
} from "@contractflow/contracts-schema";
import { financePermissions } from "./invoice-rules";
import {
  isPayable,
  leftToPay,
  paymentActions,
  paymentNextStep,
  toPaymentRequest,
} from "./payment-rules";

const client = (
  role: EClientContractRole,
  contractStatus = EContractStatus.ACTIVE,
) =>
  financePermissions({
    roles: [role],
    partyType: EPartyType.AWARDING,
    contractStatus,
    archived: false,
  });
const contractor = financePermissions({
  roles: [EContractorContractRole.FINANCE_OFFICER],
  partyType: EPartyType.AWARDED,
  contractStatus: EContractStatus.ACTIVE,
  archived: false,
});

describe("payment permissions", () => {
  it("lets the client record, its Director decide, and the contractor confirm", () => {
    expect(client(EClientContractRole.FINANCE_OFFICER)).toMatchObject({
      canRecordPayments: true,
      canDecidePayments: false,
      canConfirmReceipt: false,
    });
    expect(client(EClientContractRole.FINANCE_DIRECTOR)).toMatchObject({
      canRecordPayments: true,
      canDecidePayments: true,
    });
    expect(contractor).toMatchObject({
      canRecordPayments: false,
      canConfirmReceipt: true,
    });
  });

  it("still pays certified invoices on a suspended contract", () => {
    const suspended = client(
      EClientContractRole.FINANCE_DIRECTOR,
      EContractStatus.SUSPENDED,
    );
    expect(suspended).toMatchObject({
      canCertify: false,
      canRecordPayments: true,
      canDecidePayments: true,
    });
    expect(suspended.statusNotice).toMatch(/can still be paid/);
  });

  it("needs another Director for a Director's own payment", () => {
    const director = client(EClientContractRole.FINANCE_DIRECTOR);
    const pending = {
      status: EPaymentStatus.PENDING_APPROVAL,
      recordedById: "me",
    };
    expect(paymentActions(pending, director, "me")).toMatchObject({
      decide: false,
      cancel: true,
    });
    expect(paymentActions(pending, director, "other")).toMatchObject({
      decide: true,
      cancel: false,
    });
    expect(
      paymentActions(
        { status: EPaymentStatus.APPROVED, recordedById: "x" },
        contractor,
        "c",
      ).confirmReceipt,
    ).toBe(true);
  });

  it("says what comes next", () => {
    const sides = { issuer: "contractor", payer: "client" };
    expect(paymentNextStep({ status: EPaymentStatus.APPROVED }, sides)).toBe(
      "The contractor confirms receiving it",
    );
  });
});

describe("amounts", () => {
  it("counts recorded, approved and received payments, not rejected or cancelled", () => {
    expect(
      leftToPay("1000", [
        { status: EPaymentStatus.PENDING_APPROVAL, amountMinor: "100" },
        { status: EPaymentStatus.APPROVED, amountMinor: "200" },
        { status: EPaymentStatus.RECEIVED, amountMinor: "300" },
        { status: EPaymentStatus.REJECTED, amountMinor: "400" },
        { status: EPaymentStatus.CANCELLED, amountMinor: "400" },
      ]),
    ).toBe(BigInt(400));
    expect(isPayable(EInvoiceStatus.PARTIALLY_PAID)).toBe(true);
    expect(isPayable(EInvoiceStatus.PAID)).toBe(false);
  });

  const values = {
    amount: "1,000.00",
    paymentMethod: EPaymentMethod.CHEQUE,
    paymentDate: "2027-02-10",
    externalReference: " CHQ-9 ",
    notes: "",
  };
  const context = {
    invoiceId: "inv-1",
    currencyCode: "NGN",
    left: BigInt(100000),
    today: "2027-02-10",
    issueDate: "2027-02-01",
    idempotencyKey: "key-12345678",
  };

  it("sends minor units with the form's key", () => {
    expect(toPaymentRequest(values, context).request).toEqual({
      invoiceId: "inv-1",
      amountMinor: "100000",
      paymentMethod: EPaymentMethod.CHEQUE,
      paymentDate: "2027-02-10",
      externalReference: "CHQ-9",
      notes: null,
      idempotencyKey: "key-12345678",
    });
  });

  it("refuses too much, nothing, future and too early dates", () => {
    expect(
      toPaymentRequest({ ...values, amount: "1,000.01" }, context).errors,
    ).toHaveProperty("amount");
    expect(
      toPaymentRequest({ ...values, amount: "0" }, context).errors,
    ).toHaveProperty("amount");
    expect(
      toPaymentRequest({ ...values, paymentDate: "2027-02-11" }, context)
        .errors,
    ).toEqual({ paymentDate: "A payment date can't be in the future." });
    expect(
      toPaymentRequest({ ...values, paymentDate: "2027-01-31" }, context)
        .errors,
    ).toHaveProperty("paymentDate");
  });
});
