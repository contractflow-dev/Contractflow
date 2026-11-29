import type {
  ContractSite,
  CorrectSiteDailyLogRequest,
  CreateSiteDailyLogRequest,
  IPaginatedResponse,
  IPaginationQuery,
  SiteDailyLog,
  SiteDailyLogCalendar,
  SiteDailyLogCopyForward,
  SiteDailyLogDetail,
  SiteDailyLogListQuery,
  UpdateSiteDailyLogRequest,
} from "@contractflow/contracts-schema";
import { api, contractRoute } from "./api";

export type {
  ContractSite,
  CreateSiteDailyLogRequest,
  SiteDailyLog,
  SiteDailyLogAttachment,
  SiteDailyLogCalendar,
  SiteDailyLogCalendarDay,
  SiteDailyLogCopyForward,
  SiteDailyLogDetail,
  SiteDailyLogEquipmentLine,
  SiteDailyLogLabourLine,
  SiteDailyLogVisitorLine,
  UpdateSiteDailyLogRequest,
} from "@contractflow/contracts-schema";

export interface DailyLogScope {
  companyId: string;
  contractId: string;
}

type OneLog = DailyLogScope & { logId: string };

const logsTag = (contractId: string) => ({
  type: "DailyLogs" as const,
  id: contractId,
});

const changed = (error: unknown, contractId: string) =>
  error
    ? []
    : [logsTag(contractId), { type: "Contract" as const, id: contractId }];

/**
 * Daily site logs (`/contract/daily-logs`) and the Project workspace's sites
 * (`/contract/sites`). The API decides who may read and write.
 */
export const dailyLogsApi = api
  .enhanceEndpoints({ addTagTypes: ["DailyLogs"] })
  .injectEndpoints({
    endpoints: (builder) => ({
      getProjectSites: builder.query<
        IPaginatedResponse<ContractSite>,
        DailyLogScope
      >({
        query: ({ companyId, contractId }) => ({
          ...contractRoute(companyId, contractId, "/sites"),
          params: { page: 1, limit: 100 },
        }),
        providesTags: (_r, _e, { contractId }) => [logsTag(contractId)],
      }),

      getDailyLogs: builder.query<
        IPaginatedResponse<SiteDailyLog>,
        DailyLogScope & IPaginationQuery & SiteDailyLogListQuery
      >({
        query: ({ companyId, contractId, ...params }) => ({
          ...contractRoute(companyId, contractId, "/daily-logs"),
          params,
        }),
        providesTags: (_r, _e, { contractId }) => [logsTag(contractId)],
      }),

      getDailyLogCalendar: builder.query<
        SiteDailyLogCalendar,
        DailyLogScope & {
          fromDay: string;
          toDay: string;
          contractSiteId?: string;
        }
      >({
        query: ({ companyId, contractId, ...params }) => ({
          ...contractRoute(companyId, contractId, "/daily-logs/calendar"),
          params,
        }),
        providesTags: (_r, _e, { contractId }) => [logsTag(contractId)],
      }),

      getDailyLog: builder.query<SiteDailyLogDetail, OneLog>({
        query: ({ companyId, contractId, logId }) =>
          contractRoute(companyId, contractId, `/daily-logs/${logId}`),
        providesTags: (_r, _e, { contractId }) => [logsTag(contractId)],
      }),

      getDailyLogCopyForward: builder.query<
        SiteDailyLogCopyForward,
        DailyLogScope & { contractSiteId: string; logDate: string }
      >({
        query: ({ companyId, contractId, ...params }) => ({
          ...contractRoute(companyId, contractId, "/daily-logs/copy-forward"),
          params,
        }),
      }),

      createDailyLog: builder.mutation<
        SiteDailyLogDetail,
        DailyLogScope & { body: CreateSiteDailyLogRequest }
      >({
        query: ({ companyId, contractId, body }) => ({
          ...contractRoute(companyId, contractId, "/daily-logs"),
          method: "POST",
          body,
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),

      updateDailyLog: builder.mutation<
        SiteDailyLogDetail,
        OneLog & { body: UpdateSiteDailyLogRequest }
      >({
        query: ({ companyId, contractId, logId, body }) => ({
          ...contractRoute(companyId, contractId, `/daily-logs/${logId}`),
          method: "PATCH",
          body,
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),

      submitDailyLog: builder.mutation<SiteDailyLogDetail, OneLog>({
        query: ({ companyId, contractId, logId }) => ({
          ...contractRoute(
            companyId,
            contractId,
            `/daily-logs/${logId}/submit`,
          ),
          method: "POST",
          body: {},
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),

      correctDailyLog: builder.mutation<
        SiteDailyLogDetail,
        OneLog & { body: CorrectSiteDailyLogRequest }
      >({
        query: ({ companyId, contractId, logId, body }) => ({
          ...contractRoute(
            companyId,
            contractId,
            `/daily-logs/${logId}/corrections`,
          ),
          method: "POST",
          body,
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),

      discardDailyLog: builder.mutation<void, OneLog>({
        query: ({ companyId, contractId, logId }) => ({
          ...contractRoute(companyId, contractId, `/daily-logs/${logId}`),
          method: "DELETE",
        }),
        invalidatesTags: (_r, error, { contractId }) =>
          changed(error, contractId),
      }),
    }),
  });

export const {
  useGetProjectSitesQuery,
  useGetDailyLogsQuery,
  useGetDailyLogCalendarQuery,
  useGetDailyLogQuery,
  useLazyGetDailyLogCopyForwardQuery,
  useCreateDailyLogMutation,
  useUpdateDailyLogMutation,
  useSubmitDailyLogMutation,
  useCorrectDailyLogMutation,
  useDiscardDailyLogMutation,
} = dailyLogsApi;
