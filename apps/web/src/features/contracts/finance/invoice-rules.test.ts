import { describe, expect, it } from "vitest";
import {
  EClientContractRole,
  EContractStatus,
  EContractorContractRole,
  EInvoiceStatus,
  EInvoiceType,
  EPartyType,
} from "@contractflow/contracts-schema";
import type { BillableMilestone } from "@/services/invoicesApi";
import {
  emptyInvoiceValues,
  financePermissions,
  financeSides,
  invoiceActions,
  invoiceNextStep,
  toInvoiceRequest,
  typedGross,
} from "./invoice-rules";

const base = {
  contractStatus: EContractStatus.ACTIVE,
  archived: false,
};

describe("financePermissions", () => {
  it("lets the contractor's finance roles issue and the client's certify", () => {
    const issuer = financePermissions({
      ...base,
      roles: [EContractorContractRole.FINANCE_OFFICER],
      partyType: EPartyType.AWARDED,
    });
    expect(issuer).toMatchObject({ canIssue: true, canCertify: false });
    const certifier = financePermissions({
      ...base,
      roles: [EClientContractRole.FINANCE_DIRECTOR],
      partyType: EPartyType.AWARDING,
    });
    expect(certifier).toMatchObject({ canIssue: false, canCertify: true });
  });

  it("gives other roles nothing to do", () => {
    expect(
      financePermissions({
        ...base,
        roles: [EContractorContractRole.CONTRACTOR_PROJECT_LEAD],
        partyType: EPartyType.AWARDED,
      }),
    ).toMatchObject({ canIssue: false, canCertify: false });
  });

  it("stops invoicing on a draft, suspended or archived contract, and says why", () => {
    const finance = {
      roles: [EContractorContractRole.FINANCE_OFFICER],
      partyType: EPartyType.AWARDED,
    };
    for (const [contractStatus, archived, notice] of [
      [EContractStatus.DRAFT, false, /still a draft/],
      [EContractStatus.SUSPENDED, false, /suspended/],
      [EContractStatus.ACTIVE, true, /archived/],
    ] as const) {
      const permissions = financePermissions({
        ...finance,
        contractStatus,
        archived,
      });
      expect(permissions.canIssue).toBe(false);
      expect(permissions.statusNotice).toMatch(notice);
    }
    for (const contractStatus of [
      EContractStatus.DEFECTS_LIABILITY,
      EContractStatus.COMPLETED,
    ]) {
      expect(
        financePermissions({ ...finance, contractStatus, archived: false })
          .canIssue,
      ).toBe(true);
    }
  });
});

describe("invoice steps", () => {
  const issuer = financePermissions({
    ...base,
    roles: [EContractorContractRole.FINANCE_OFFICER],
    partyType: EPartyType.AWARDED,
  });
  const certifier = financePermissions({
    ...base,
    roles: [EClientContractRole.FINANCE_OFFICER],
    partyType: EPartyType.AWARDING,
  });

  it("offers each side its own step", () => {
    const draft = { status: EInvoiceStatus.DRAFT, resubmittedBy: null };
    expect(invoiceActions(draft, issuer)).toMatchObject({
      edit: true,
      submit: true,
      discard: true,
      decide: false,
    });
    const submitted = { status: EInvoiceStatus.SUBMITTED, resubmittedBy: null };
    expect(invoiceActions(submitted, issuer).decide).toBe(false);
    expect(invoiceActions(submitted, certifier).decide).toBe(true);
  });

  it("resubmits a rejected invoice once", () => {
    expect(
      invoiceActions(
        { status: EInvoiceStatus.REJECTED, resubmittedBy: null },
        issuer,
      ).resubmit,
    ).toBe(true);
    expect(
      invoiceActions(
        {
          status: EInvoiceStatus.REJECTED,
          resubmittedBy: {
            id: "i2",
            invoiceNumber: "INV-002",
            status: EInvoiceStatus.DRAFT,
          },
        },
        issuer,
      ).resubmit,
    ).toBe(false);
  });

  it("names the sides of a subcontract", () => {
    expect(financeSides({ parentContractId: null })).toEqual({
      issuer: "contractor",
      payer: "client",
    });
    const sub = financeSides({ parentContractId: "parent" });
    expect(sub).toEqual({ issuer: "subcontractor", payer: "main contractor" });
    expect(invoiceNextStep({ status: EInvoiceStatus.SUBMITTED }, sub)).toBe(
      "The main contractor's finance team certifies or rejects it",
    );
  });
});

describe("toInvoiceRequest", () => {
  const billable: BillableMilestone[] = [
    {
      milestoneId: "m1",
      title: "Foundations",
      stageName: "Construction",
      amountMinor: "10000000",
      approvedBps: 8000,
      approvedAmountMinor: "8000000",
      invoicedMinor: "3000000",
      billableMinor: "5000000",
    },
  ];
  const values = {
    ...emptyInvoiceValues(),
    periodStart: "2027-01-01",
    periodEnd: "2027-01-31",
    vatRate: "7.5",
    withholdingRate: "5",
  };

  it("sends whole minor units and basis points", () => {
    const built = toInvoiceRequest(
      { ...values, lines: { m1: "50,000.00" }, attachments: ["doc-1"] },
      "NGN",
      billable,
    );
    expect(built.request).toEqual({
      invoiceType: EInvoiceType.INTERIM,
      periodStart: "2027-01-01",
      periodEnd: "2027-01-31",
      vatRateBps: 750,
      withholdingTaxRateBps: 500,
      lines: [{ milestoneId: "m1", amountMinor: "5000000" }],
      attachments: [{ documentId: "doc-1" }],
    });
  });

  it("refuses more than is left, empty invoices and backwards periods", () => {
    expect(
      toInvoiceRequest(
        { ...values, lines: { m1: "50,000.01" } },
        "NGN",
        billable,
      ).errors,
    ).toEqual({
      "line-m1": "That is more than is left to invoice on this milestone.",
    });
    expect(toInvoiceRequest(values, "NGN", billable).errors).toHaveProperty(
      "lines",
    );
    expect(
      toInvoiceRequest(
        { ...values, periodEnd: "2026-12-31", lines: { m1: "1" } },
        "NGN",
        billable,
      ).errors,
    ).toHaveProperty("periodEnd");
    expect(
      toInvoiceRequest(
        { ...values, vatRate: "101", lines: { m1: "1" } },
        "NGN",
        billable,
      ).errors,
    ).toHaveProperty("vatRate");
  });

  it("totals the typed lines", () => {
    expect(
      typedGross({ lines: { a: "1,000.50", b: "2", c: "x" } }, "NGN"),
    ).toBe(BigInt(100250));
  });
});
