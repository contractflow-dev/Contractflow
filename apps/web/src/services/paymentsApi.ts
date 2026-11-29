import type {
  IPaginatedResponse,
  IPaginationQuery,
  Payment,
  PaymentListQuery,
  RecordPaymentRequest,
} from "@contractflow/contracts-schema";
import { api, contractRoute } from "./api";

export type {
  Payment,
  RecordPaymentRequest,
} from "@contractflow/contracts-schema";

export interface PaymentScope {
  companyId: string;
  contractId: string;
}

type OnePayment = PaymentScope & { paymentId: string };

/** Payments share the invoices' tag: receiving one changes its invoice. */
const financeTag = (contractId: string) => ({
  type: "Invoices" as const,
  id: contractId,
});

const changed = (error: unknown, contractId: string) =>
  error
    ? []
    : [financeTag(contractId), { type: "Contract" as const, id: contractId }];

type Step = "approve" | "reject" | "cancel" | "confirm-receipt";

/**
 * Payments, Finance workspace (`/contract/payments`). The client's finance
 * role records them, a Finance Director other than the recorder approves or
 * rejects them, and the contractor's finance role confirms receipt.
 */
export const paymentsApi = api
  .enhanceEndpoints({ addTagTypes: ["Invoices"] })
  .injectEndpoints({
    endpoints: (builder) => ({
      getPayments: builder.query<
        IPaginatedResponse<Payment>,
        PaymentScope & IPaginationQuery & PaymentListQuery
      >({
        query: ({ companyId, contractId, ...params }) => ({
          ...contractRoute(companyId, contractId, "/payments"),
          params,
        }),
        providesTags: (_r, _e, { contractId }) => [financeTag(contractId)],
      }),

      recordPayment: builder.mutation<
        Payment,
        PaymentScope & { body: RecordPaymentRequest }
      >({
        query: ({ companyId, contractId, body }) => ({
          ...contractRoute(companyId, contractId, "/payments"),
          method: "POST",
          body,
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),

      actOnPayment: builder.mutation<
        Payment,
        OnePayment & { step: Step; reason?: string }
      >({
        query: ({ companyId, contractId, paymentId, step, reason }) => ({
          ...contractRoute(
            companyId,
            contractId,
            `/payments/${paymentId}/${step}`,
          ),
          method: "POST",
          body: step === "reject" ? { reason } : {},
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),
    }),
  });

export const {
  useGetPaymentsQuery,
  useRecordPaymentMutation,
  useActOnPaymentMutation,
} = paymentsApi;
