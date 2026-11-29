import type {
  ContractVariation,
  ContractVariationDetail,
  ContractVariationHistoryEntry,
  ContractVariationListQuery,
  ContractVariationSummary,
  CreateContractVariationRequest,
  DecideContractVariationRequest,
  IPaginatedResponse,
  IPaginationQuery,
  UpdateContractVariationRequest,
} from "@contractflow/contracts-schema";
import { api, contractRoute } from "./api";

export type {
  ContractVariation,
  ContractVariationApproval,
  ContractVariationDetail,
  ContractVariationEvidence,
  ContractVariationHistoryEntry,
  ContractVariationListQuery,
  ContractVariationOverlap,
  ContractVariationSummary,
  ContractVariationThreshold,
  CreateContractVariationRequest,
  DecideContractVariationRequest,
  UpdateContractVariationRequest,
} from "@contractflow/contracts-schema";

/** The contract whose variations are addressed, sent as headers only. */
export interface VariationScope {
  companyId: string;
  contractId: string;
}

type OneVariation = VariationScope & { variationId: string };

/** One tag per contract covers every variation read and the summary. */
const variationsTag = (contractId: string) => ({
  type: "ContractVariations" as const,
  id: contractId,
});

/**
 * After a successful change: the variation reads, the contract (its current
 * value and revised end date can move) and its activity.
 */
const changed = (error: unknown, contractId: string) =>
  error
    ? []
    : [
        variationsTag(contractId),
        { type: "Contract" as const, id: contractId },
      ];

/**
 * Contract variations: `/contract/variations` (Project workspace) and
 * `/contract/variation-approvals` (the client Company Administrator's second
 * approval). The API decides who may read and act.
 */
export const variationsApi = api
  .enhanceEndpoints({ addTagTypes: ["ContractVariations"] })
  .injectEndpoints({
    endpoints: (builder) => ({
      getContractVariations: builder.query<
        IPaginatedResponse<ContractVariation>,
        VariationScope & IPaginationQuery & ContractVariationListQuery
      >({
        query: ({ companyId, contractId, ...params }) => ({
          ...contractRoute(companyId, contractId, "/variations"),
          params,
        }),
        providesTags: (_r, _e, { contractId }) => [variationsTag(contractId)],
      }),

      getContractVariationSummary: builder.query<
        ContractVariationSummary,
        VariationScope
      >({
        query: ({ companyId, contractId }) =>
          contractRoute(companyId, contractId, "/variations/summary"),
        providesTags: (_r, _e, { contractId }) => [variationsTag(contractId)],
      }),

      getContractVariation: builder.query<
        ContractVariationDetail,
        OneVariation
      >({
        query: ({ companyId, contractId, variationId }) =>
          contractRoute(companyId, contractId, `/variations/${variationId}`),
        providesTags: (_r, _e, { contractId }) => [variationsTag(contractId)],
      }),

      getContractVariationHistory: builder.query<
        ContractVariationHistoryEntry[],
        OneVariation
      >({
        query: ({ companyId, contractId, variationId }) =>
          contractRoute(
            companyId,
            contractId,
            `/variations/${variationId}/history`,
          ),
        providesTags: (_r, _e, { contractId }) => [variationsTag(contractId)],
      }),

      createContractVariation: builder.mutation<
        ContractVariationDetail,
        VariationScope & { body: CreateContractVariationRequest }
      >({
        query: ({ companyId, contractId, body }) => ({
          ...contractRoute(companyId, contractId, "/variations"),
          method: "POST",
          body,
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),

      updateContractVariation: builder.mutation<
        ContractVariationDetail,
        OneVariation & { body: UpdateContractVariationRequest }
      >({
        query: ({ companyId, contractId, variationId, body }) => ({
          ...contractRoute(companyId, contractId, `/variations/${variationId}`),
          method: "PATCH",
          body,
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),

      /**
       * A workflow step on `/variations/:id/<step>`: submit, review,
       * request-information, resubmit, decision or withdraw.
       */
      actOnContractVariation: builder.mutation<
        ContractVariationDetail,
        OneVariation & {
          step:
            | "submit"
            | "review"
            | "request-information"
            | "resubmit"
            | "decision"
            | "withdraw";
          body?: object;
        }
      >({
        query: ({ companyId, contractId, variationId, step, body }) => ({
          ...contractRoute(
            companyId,
            contractId,
            `/variations/${variationId}/${step}`,
          ),
          method: "POST",
          body: body ?? {},
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),

      // --- Second approval (client Company Administrator) -------------------

      getVariationApprovals: builder.query<
        IPaginatedResponse<ContractVariation>,
        VariationScope & IPaginationQuery & ContractVariationListQuery
      >({
        query: ({ companyId, contractId, ...params }) => ({
          ...contractRoute(companyId, contractId, "/variation-approvals"),
          params,
        }),
        providesTags: (_r, _e, { contractId }) => [variationsTag(contractId)],
      }),

      getVariationApproval: builder.query<
        ContractVariationDetail,
        OneVariation
      >({
        query: ({ companyId, contractId, variationId }) =>
          contractRoute(
            companyId,
            contractId,
            `/variation-approvals/${variationId}`,
          ),
        providesTags: (_r, _e, { contractId }) => [variationsTag(contractId)],
      }),

      getVariationApprovalHistory: builder.query<
        ContractVariationHistoryEntry[],
        OneVariation
      >({
        query: ({ companyId, contractId, variationId }) =>
          contractRoute(
            companyId,
            contractId,
            `/variation-approvals/${variationId}/history`,
          ),
        providesTags: (_r, _e, { contractId }) => [variationsTag(contractId)],
      }),

      decideVariationApproval: builder.mutation<
        ContractVariationDetail,
        OneVariation & { body: DecideContractVariationRequest }
      >({
        query: ({ companyId, contractId, variationId, body }) => ({
          ...contractRoute(
            companyId,
            contractId,
            `/variation-approvals/${variationId}/decision`,
          ),
          method: "POST",
          body,
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),

      createVariationApprovalDownloadUrl: builder.mutation<
        { url: string },
        OneVariation & { evidenceId: string }
      >({
        query: ({ companyId, contractId, variationId, evidenceId }) => ({
          ...contractRoute(
            companyId,
            contractId,
            `/variation-approvals/${variationId}/evidence/${evidenceId}/download-url`,
          ),
          method: "POST",
        }),
      }),
    }),
  });

export const {
  useGetContractVariationsQuery,
  useGetContractVariationSummaryQuery,
  useGetContractVariationQuery,
  useGetContractVariationHistoryQuery,
  useCreateContractVariationMutation,
  useUpdateContractVariationMutation,
  useActOnContractVariationMutation,
  useGetVariationApprovalsQuery,
  useGetVariationApprovalQuery,
  useGetVariationApprovalHistoryQuery,
  useDecideVariationApprovalMutation,
  useCreateVariationApprovalDownloadUrlMutation,
} = variationsApi;
