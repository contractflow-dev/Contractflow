"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { RiAddLine } from "@remixicon/react";
import { EInvoiceStatus } from "@contractflow/contracts-schema";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { TONE_VARIANT } from "@/components/status-badge/status-badge";
import {
  DataTable,
  DataTableEmpty,
  type DataTableColumn,
} from "@/components/data-table/data-table";
import { DataTableFilters } from "@/components/data-table/data-table-filters";
import { ListCard } from "@/components/data-table/list-card";
import {
  DataTableSearch,
  DataTableToolbar,
} from "@/components/data-table/data-table-toolbar";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useKeepPageInRange, usePagination } from "@/hooks/use-pagination";
import { getApiErrorMessage } from "@/lib/apiError";
import { formatCalendarDate, formatMoneyMinor } from "@/lib/format";
import { useGetInvoicesQuery, type Invoice } from "@/services/invoicesApi";
import { ProjectStatusNotice } from "../project/project-ui";
import { DayRange } from "../project/project-ui";
import { contractWorkspaceHref } from "../contract-workspaces";
import { InvoiceSheet } from "./invoice-form";
import {
  INVOICE_STATUS,
  financeSides,
  invoiceNextStep,
  invoiceTypeLabel,
  type FinanceContext,
} from "./invoice-rules";

export function invoiceHref(contractId: string, invoiceId: string) {
  return `${contractWorkspaceHref(contractId, "finance", "invoices")}/${invoiceId}`;
}

export function InvoiceStatus({
  invoice,
}: {
  invoice: Pick<Invoice, "status">;
}) {
  const { label, tone } = INVOICE_STATUS[invoice.status];
  return (
    <Badge variant={TONE_VARIANT[tone]} data-status={invoice.status}>
      {label}
    </Badge>
  );
}

/**
 * The contract's invoices: the contractor's own drafts and every submitted
 * one, newest first. The contractor's finance role drafts them.
 */
export function FinanceInvoices({ finance }: { finance: FinanceContext }) {
  const { companyId, contractId, contract, permissions } = finance;
  const router = useRouter();
  const sides = financeSides(contract);
  const pagination = usePagination(20);
  const [status, setStatus] = useState<EInvoiceStatus | "">("");
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const term = useDebouncedValue(search.trim(), 300);
  const invoices = useGetInvoicesQuery({
    companyId,
    contractId,
    page: pagination.page,
    limit: pagination.limit,
    ...(status ? { status } : {}),
    ...(term ? { search: term } : {}),
  });
  useKeepPageInRange(invoices.currentData?.meta, pagination.setPage);
  const filtered = Boolean(status || term);

  const columns: ReadonlyArray<DataTableColumn<Invoice>> = [
    {
      id: "invoice",
      header: "Invoice",
      wrap: true,
      className: "min-w-40",
      cell: (invoice) => (
        <>
          <Link
            href={invoiceHref(contractId, invoice.id)}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            {invoice.invoiceNumber}
          </Link>
          <span className="block text-xs text-muted-foreground">
            {invoiceTypeLabel(invoice.invoiceType)} ·{" "}
            <DayRange from={invoice.periodStart} to={invoice.periodEnd} />
          </span>
        </>
      ),
    },
    {
      id: "status",
      header: "Status",
      wrap: true,
      cell: (invoice) => (
        <div className="space-y-1">
          <InvoiceStatus invoice={invoice} />
          <span className="block text-xs text-muted-foreground">
            {invoiceNextStep(invoice, sides)}
          </span>
        </div>
      ),
    },
    {
      id: "gross",
      header: "Gross",
      numeric: true,
      hideBelow: "md",
      cell: (invoice) =>
        formatMoneyMinor(invoice.grossAmountMinor, invoice.currencyCode),
    },
    {
      id: "net",
      header: "Net payable",
      numeric: true,
      cell: (invoice) =>
        formatMoneyMinor(invoice.netPayableMinor, invoice.currencyCode),
    },
    {
      id: "due",
      header: "Due",
      hideBelow: "lg",
      cell: (invoice) =>
        invoice.dueDate ? formatCalendarDate(invoice.dueDate) : "On submission",
    },
  ];

  return (
    <div className="space-y-4">
      <ProjectStatusNotice notice={permissions.statusNotice} />
      <ListCard
        title="Invoices"
        description={`The ${sides.issuer} invoices approved payment milestones; the ${sides.payer}'s finance team certifies each one. Retention and advance recovery are deducted automatically.`}
        action={
          permissions.canIssue ? (
            <Button type="button" onClick={() => setAdding(true)}>
              <RiAddLine aria-hidden="true" data-icon="inline-start" />
              Draft an invoice
            </Button>
          ) : null
        }
      >
        <DataTableToolbar>
          <DataTableSearch
            id="invoice-search"
            label="Search invoices"
            formLabel="Invoices"
            placeholder="Invoice number"
            value={search}
            onChange={(value) => {
              setSearch(value);
              pagination.resetPage();
            }}
            onSubmit={(event) => event.preventDefault()}
            onClear={() => setSearch("")}
          />
          <DataTableFilters
            label="invoices"
            fields={[
              {
                kind: "select",
                id: "status",
                group: "Invoice",
                label: "Status",
                value: status,
                options: [
                  { value: "", label: "Any status" },
                  ...Object.values(EInvoiceStatus).map((value) => ({
                    value,
                    label: INVOICE_STATUS[value].label,
                  })),
                ],
              },
            ]}
            onApply={(next) => {
              setStatus(next.status as EInvoiceStatus | "");
              pagination.resetPage();
            }}
          />
        </DataTableToolbar>
        <DataTable
          label="Invoices"
          columns={columns}
          rows={invoices.currentData?.data ?? []}
          getRowKey={(invoice) => invoice.id}
          isLoading={invoices.isLoading}
          loadingLabel="Loading invoices…"
          error={
            invoices.error
              ? getApiErrorMessage(
                  invoices.error,
                  "Unable to load the invoices.",
                )
              : null
          }
          onRetry={() => void invoices.refetch()}
          empty={
            filtered ? (
              <DataTableEmpty
                title="No invoices match"
                action={
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setSearch("");
                      setStatus("");
                      pagination.resetPage();
                    }}
                  >
                    Clear filters
                  </Button>
                }
              />
            ) : (
              <DataTableEmpty
                title="No invoices yet"
                description={
                  permissions.canIssue
                    ? "Draft an invoice for the approved work on your payment milestones."
                    : `The ${sides.issuer}'s finance team raises invoices; they appear here once submitted.`
                }
              />
            )
          }
          pagination={
            invoices.currentData
              ? {
                  meta: invoices.currentData.meta,
                  itemLabel: "invoices",
                  isFetching: invoices.isFetching,
                  onPageChange: pagination.setPage,
                  onPageSizeChange: pagination.setLimit,
                }
              : undefined
          }
        />
      </ListCard>
      <InvoiceSheet
        finance={finance}
        open={adding}
        invoice={null}
        onClose={() => setAdding(false)}
        onSaved={(saved) => router.push(invoiceHref(contractId, saved.id))}
      />
    </div>
  );
}
