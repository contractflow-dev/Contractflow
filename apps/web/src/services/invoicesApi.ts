import type {
  BillableMilestone,
  CreateInvoiceRequest,
  FinanceSummary,
  Invoice,
  InvoiceDetail,
  InvoiceListQuery,
  IPaginatedResponse,
  IPaginationQuery,
  UpdateInvoiceRequest,
} from "@contractflow/contracts-schema";
import { api, contractRoute } from "./api";

export type {
  BillableMilestone,
  CreateInvoiceRequest,
  FinanceSummary,
  Invoice,
  InvoiceAdjustmentLine,
  InvoiceAttachment,
  InvoiceDetail,
  InvoiceLine,
  UpdateInvoiceRequest,
} from "@contractflow/contracts-schema";

export interface InvoiceScope {
  companyId: string;
  contractId: string;
}

type OneInvoice = InvoiceScope & { invoiceId: string };

const invoicesTag = (contractId: string) => ({
  type: "Invoices" as const,
  id: contractId,
});

const changed = (error: unknown, contractId: string) =>
  error
    ? []
    : [invoicesTag(contractId), { type: "Contract" as const, id: contractId }];

/**
 * Invoices, Finance workspace (`/contract/invoices`). The contractor's
 * finance role drafts and submits; the client's certifies or rejects. The
 * API decides who may do what, and calculates every amount.
 */
export const invoicesApi = api
  .enhanceEndpoints({ addTagTypes: ["Invoices"] })
  .injectEndpoints({
    endpoints: (builder) => ({
      getInvoices: builder.query<
        IPaginatedResponse<Invoice>,
        InvoiceScope & IPaginationQuery & InvoiceListQuery
      >({
        query: ({ companyId, contractId, ...params }) => ({
          ...contractRoute(companyId, contractId, "/invoices"),
          params,
        }),
        providesTags: (_r, _e, { contractId }) => [invoicesTag(contractId)],
      }),

      getFinanceSummary: builder.query<FinanceSummary, InvoiceScope>({
        query: ({ companyId, contractId }) =>
          contractRoute(companyId, contractId, "/invoices/summary"),
        providesTags: (_r, _e, { contractId }) => [invoicesTag(contractId)],
      }),

      getBillableMilestones: builder.query<BillableMilestone[], InvoiceScope>({
        query: ({ companyId, contractId }) =>
          contractRoute(companyId, contractId, "/invoices/billable-milestones"),
        providesTags: (_r, _e, { contractId }) => [invoicesTag(contractId)],
      }),

      getInvoice: builder.query<InvoiceDetail, OneInvoice>({
        query: ({ companyId, contractId, invoiceId }) =>
          contractRoute(companyId, contractId, `/invoices/${invoiceId}`),
        providesTags: (_r, _e, { contractId }) => [invoicesTag(contractId)],
      }),

      createInvoice: builder.mutation<
        InvoiceDetail,
        InvoiceScope & { body: CreateInvoiceRequest }
      >({
        query: ({ companyId, contractId, body }) => ({
          ...contractRoute(companyId, contractId, "/invoices"),
          method: "POST",
          body,
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),

      updateInvoice: builder.mutation<
        InvoiceDetail,
        OneInvoice & { body: UpdateInvoiceRequest }
      >({
        query: ({ companyId, contractId, invoiceId, body }) => ({
          ...contractRoute(companyId, contractId, `/invoices/${invoiceId}`),
          method: "PATCH",
          body,
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),

      submitInvoice: builder.mutation<InvoiceDetail, OneInvoice>({
        query: ({ companyId, contractId, invoiceId }) => ({
          ...contractRoute(
            companyId,
            contractId,
            `/invoices/${invoiceId}/submit`,
          ),
          method: "POST",
          body: {},
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),

      discardInvoice: builder.mutation<void, OneInvoice>({
        query: ({ companyId, contractId, invoiceId }) => ({
          ...contractRoute(companyId, contractId, `/invoices/${invoiceId}`),
          method: "DELETE",
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),

      certifyInvoice: builder.mutation<
        InvoiceDetail,
        OneInvoice & { note?: string | null }
      >({
        query: ({ companyId, contractId, invoiceId, note }) => ({
          ...contractRoute(
            companyId,
            contractId,
            `/invoices/${invoiceId}/certify`,
          ),
          method: "POST",
          body: note ? { note } : {},
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),

      rejectInvoice: builder.mutation<
        InvoiceDetail,
        OneInvoice & { reason: string }
      >({
        query: ({ companyId, contractId, invoiceId, reason }) => ({
          ...contractRoute(
            companyId,
            contractId,
            `/invoices/${invoiceId}/reject`,
          ),
          method: "POST",
          body: { reason },
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),
    }),
  });

export const {
  useGetInvoicesQuery,
  useGetFinanceSummaryQuery,
  useGetBillableMilestonesQuery,
  useGetInvoiceQuery,
  useCreateInvoiceMutation,
  useUpdateInvoiceMutation,
  useSubmitInvoiceMutation,
  useDiscardInvoiceMutation,
  useCertifyInvoiceMutation,
  useRejectInvoiceMutation,
} = invoicesApi;
