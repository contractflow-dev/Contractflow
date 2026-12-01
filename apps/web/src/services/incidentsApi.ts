import type {
  HseAssignee,
  HseCorrectiveAction,
  HseCorrectiveActionListQuery,
  HseIncident,
  HseIncidentDetail,
  HseIncidentListQuery,
  HseIncidentPersonInput,
  HseSite,
  HseSummary,
  IPaginatedResponse,
  IPaginationQuery,
  RaiseHseCorrectiveActionRequest,
  ReportHseIncidentRequest,
  UpdateHseIncidentRequest,
} from "@contractflow/contracts-schema";
import { api, contractRoute } from "./api";

export type {
  HseAssignee,
  HseCorrectiveAction,
  HseIncident,
  HseIncidentDetail,
  HseIncidentPerson,
  HseIncidentPersonInput,
  HseSite,
  HseSummary,
  ReportHseIncidentRequest,
  UpdateHseIncidentRequest,
} from "@contractflow/contracts-schema";

export interface IncidentScope {
  companyId: string;
  contractId: string;
}

type OneIncident = IncidentScope & { incidentId: string };
type OneAction = IncidentScope & { actionId: string };

const tag = (contractId: string) => ({
  type: "Incidents" as const,
  id: contractId,
});

const changed = (error: unknown, contractId: string) =>
  error ? [] : [tag(contractId), { type: "Contract" as const, id: contractId }];

const hse = (companyId: string, contractId: string, path: string) =>
  contractRoute(companyId, contractId, `/hse${path}`);

export type IncidentStep = "investigate" | "submit" | "return" | "close";
export type ActionStep = "complete" | "cancel" | "verify" | "return";

/**
 * HSE incidents and corrective actions (`/contract/hse/...`). HSE roles and
 * site staff report; the contractor's HSE role investigates; the client's
 * HSE Manager verifies and closes. The API decides every step.
 */
export const incidentsApi = api
  .enhanceEndpoints({ addTagTypes: ["Incidents"] })
  .injectEndpoints({
    endpoints: (builder) => ({
      getIncidents: builder.query<
        IPaginatedResponse<HseIncident>,
        IncidentScope & IPaginationQuery & HseIncidentListQuery
      >({
        query: ({ companyId, contractId, ...params }) => ({
          ...hse(companyId, contractId, "/incidents"),
          params,
        }),
        providesTags: (_r, _e, { contractId }) => [tag(contractId)],
      }),

      getIncident: builder.query<HseIncidentDetail, OneIncident>({
        query: ({ companyId, contractId, incidentId }) =>
          hse(companyId, contractId, `/incidents/${incidentId}`),
        providesTags: (_r, _e, { contractId }) => [tag(contractId)],
      }),

      getHseSummary: builder.query<HseSummary, IncidentScope>({
        query: ({ companyId, contractId }) =>
          hse(companyId, contractId, "/summary"),
        providesTags: (_r, _e, { contractId }) => [tag(contractId)],
      }),

      getHseSites: builder.query<HseSite[], IncidentScope>({
        query: ({ companyId, contractId }) =>
          hse(companyId, contractId, "/sites"),
      }),

      getHseAssignees: builder.query<HseAssignee[], IncidentScope>({
        query: ({ companyId, contractId }) =>
          hse(companyId, contractId, "/assignees"),
      }),

      getCorrectiveActions: builder.query<
        IPaginatedResponse<HseCorrectiveAction>,
        IncidentScope & IPaginationQuery & HseCorrectiveActionListQuery
      >({
        query: ({ companyId, contractId, ...params }) => ({
          ...hse(companyId, contractId, "/corrective-actions"),
          params,
        }),
        providesTags: (_r, _e, { contractId }) => [tag(contractId)],
      }),

      reportIncident: builder.mutation<
        HseIncidentDetail,
        IncidentScope & { body: ReportHseIncidentRequest }
      >({
        query: ({ companyId, contractId, body }) => ({
          ...hse(companyId, contractId, "/incidents"),
          method: "POST",
          body,
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),

      updateIncident: builder.mutation<
        HseIncidentDetail,
        OneIncident & { body: UpdateHseIncidentRequest }
      >({
        query: ({ companyId, contractId, incidentId, body }) => ({
          ...hse(companyId, contractId, `/incidents/${incidentId}`),
          method: "PATCH",
          body,
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),

      setIncidentPeople: builder.mutation<
        HseIncidentDetail,
        OneIncident & { people: HseIncidentPersonInput[] }
      >({
        query: ({ companyId, contractId, incidentId, people }) => ({
          ...hse(companyId, contractId, `/incidents/${incidentId}/people`),
          method: "PUT",
          body: { people },
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),

      actOnIncident: builder.mutation<
        HseIncidentDetail,
        OneIncident & { step: IncidentStep; text?: string }
      >({
        query: ({ companyId, contractId, incidentId, step, text }) => ({
          ...hse(companyId, contractId, `/incidents/${incidentId}/${step}`),
          method: "POST",
          body:
            step === "return"
              ? { reason: text }
              : step === "close"
                ? { note: text || null }
                : {},
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),

      raiseCorrectiveAction: builder.mutation<
        HseIncidentDetail,
        OneIncident & { body: RaiseHseCorrectiveActionRequest }
      >({
        query: ({ companyId, contractId, incidentId, body }) => ({
          ...hse(companyId, contractId, `/incidents/${incidentId}/actions`),
          method: "POST",
          body,
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),

      actOnCorrectiveAction: builder.mutation<
        HseIncidentDetail,
        OneAction & { step: ActionStep; text?: string }
      >({
        query: ({ companyId, contractId, actionId, step, text }) => ({
          ...hse(
            companyId,
            contractId,
            `/corrective-actions/${actionId}/${step}`,
          ),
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
  useGetIncidentsQuery,
  useGetIncidentQuery,
  useGetHseSummaryQuery,
  useGetHseSitesQuery,
  useGetHseAssigneesQuery,
  useGetCorrectiveActionsQuery,
  useReportIncidentMutation,
  useUpdateIncidentMutation,
  useSetIncidentPeopleMutation,
  useActOnIncidentMutation,
  useRaiseCorrectiveActionMutation,
  useActOnCorrectiveActionMutation,
} = incidentsApi;
