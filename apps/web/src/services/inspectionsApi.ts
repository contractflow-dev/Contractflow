import type {
  CompleteHseInspectionRequest,
  HseInspection,
  HseInspectionDetail,
  HseInspectionFindingInput,
  HseInspectionListQuery,
  IPaginatedResponse,
  IPaginationQuery,
  RaiseHseCorrectiveActionRequest,
  ScheduleHseInspectionRequest,
  UpdateHseInspectionRequest,
} from "@contractflow/contracts-schema";
import { api, contractRoute } from "./api";

export type {
  CompleteHseInspectionRequest,
  HseInspection,
  HseInspectionDetail,
  HseInspectionFinding,
  HseInspectionFindingInput,
  ScheduleHseInspectionRequest,
  UpdateHseInspectionRequest,
} from "@contractflow/contracts-schema";

interface Scope {
  companyId: string;
  contractId: string;
}
type OneInspection = Scope & { inspectionId: string };

/**
 * Inspections share the HSE tag with incidents: a change refreshes the
 * summary and the corrective actions list too.
 */
const tag = (contractId: string) => ({
  type: "Incidents" as const,
  id: contractId,
});

const changed = (error: unknown, contractId: string) =>
  error ? [] : [tag(contractId), { type: "Contract" as const, id: contractId }];

const route = (scope: Scope, path = "") =>
  contractRoute(scope.companyId, scope.contractId, `/hse/inspections${path}`);

export type InspectionStep = "start" | "cancel";
export type InspectionActionStep = "complete" | "cancel" | "verify" | "return";

/**
 * HSE inspections (`/contract/hse/inspections/...`). Either side's HSE roles
 * run their own; the other side reads them once completed. The API decides
 * every step.
 */
export const inspectionsApi = api
  .enhanceEndpoints({ addTagTypes: ["Incidents"] })
  .injectEndpoints({
    endpoints: (builder) => ({
      getInspections: builder.query<
        IPaginatedResponse<HseInspection>,
        Scope & IPaginationQuery & HseInspectionListQuery
      >({
        query: ({ companyId, contractId, ...params }) => ({
          ...route({ companyId, contractId }),
          params,
        }),
        providesTags: (_r, _e, { contractId }) => [tag(contractId)],
      }),

      getInspection: builder.query<HseInspectionDetail, OneInspection>({
        query: ({ inspectionId, ...scope }) => route(scope, `/${inspectionId}`),
        providesTags: (_r, _e, { contractId }) => [tag(contractId)],
      }),

      scheduleInspection: builder.mutation<
        HseInspectionDetail,
        Scope & { body: ScheduleHseInspectionRequest }
      >({
        query: ({ body, ...scope }) => ({
          ...route(scope),
          method: "POST",
          body,
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),

      updateInspection: builder.mutation<
        HseInspectionDetail,
        OneInspection & { body: UpdateHseInspectionRequest }
      >({
        query: ({ inspectionId, body, ...scope }) => ({
          ...route(scope, `/${inspectionId}`),
          method: "PATCH",
          body,
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),

      actOnInspection: builder.mutation<
        HseInspectionDetail,
        OneInspection & { step: InspectionStep; text?: string }
      >({
        query: ({ inspectionId, step, text, ...scope }) => ({
          ...route(scope, `/${inspectionId}/${step}`),
          method: "POST",
          body: step === "cancel" ? { reason: text } : {},
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),

      completeInspection: builder.mutation<
        HseInspectionDetail,
        OneInspection & { body: CompleteHseInspectionRequest }
      >({
        query: ({ inspectionId, body, ...scope }) => ({
          ...route(scope, `/${inspectionId}/complete`),
          method: "POST",
          body,
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),

      /** Records a finding, or replaces one when `findingId` is given. */
      saveFinding: builder.mutation<
        HseInspectionDetail,
        OneInspection & { findingId?: string; body: HseInspectionFindingInput }
      >({
        query: ({ inspectionId, findingId, body, ...scope }) => ({
          ...route(
            scope,
            `/${inspectionId}/findings${findingId ? `/${findingId}` : ""}`,
          ),
          method: findingId ? "PATCH" : "POST",
          body,
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),

      removeFinding: builder.mutation<
        HseInspectionDetail,
        OneInspection & { findingId: string }
      >({
        query: ({ inspectionId, findingId, ...scope }) => ({
          ...route(scope, `/${inspectionId}/findings/${findingId}`),
          method: "DELETE",
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),

      raiseFindingAction: builder.mutation<
        HseInspectionDetail,
        OneInspection & {
          findingId: string;
          body: RaiseHseCorrectiveActionRequest;
        }
      >({
        query: ({ inspectionId, findingId, body, ...scope }) => ({
          ...route(scope, `/${inspectionId}/findings/${findingId}/actions`),
          method: "POST",
          body,
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),

      actOnInspectionAction: builder.mutation<
        HseInspectionDetail,
        OneInspection & {
          actionId: string;
          step: InspectionActionStep;
          text?: string;
        }
      >({
        query: ({ inspectionId, actionId, step, text, ...scope }) => ({
          ...route(scope, `/${inspectionId}/actions/${actionId}/${step}`),
          method: "POST",
          body:
            step === "complete"
              ? { note: text }
              : step === "cancel" || step === "return"
                ? { reason: text }
                : {},
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),
    }),
  });

export const {
  useGetInspectionsQuery,
  useGetInspectionQuery,
  useScheduleInspectionMutation,
  useUpdateInspectionMutation,
  useActOnInspectionMutation,
  useCompleteInspectionMutation,
  useSaveFindingMutation,
  useRemoveFindingMutation,
  useRaiseFindingActionMutation,
  useActOnInspectionActionMutation,
} = inspectionsApi;
