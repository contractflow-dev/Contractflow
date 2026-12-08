import type {
  IPaginatedResponse,
  NotificationListQuery,
  NotificationUnreadCount,
  WorkflowNotification,
} from "@contractflow/contracts-schema";
import { api, companyCollectionRoute } from "./api";

export type {
  NotificationSubject,
  NotificationUnreadCount,
  WorkflowNotification,
} from "@contractflow/contracts-schema";

interface CompanyScope {
  companyId: string;
}

/**
 * Every notification read shares one tag, so marking one read refreshes the
 * bell, its count and the full list together. The company is in every cache
 * key: switching company never shows the last one's notifications.
 */
const TAG = { type: "Notification" as const, id: "LIST" };
const changed = (error: unknown) => (error ? [] : [TAG]);

const notifications = (companyId: string, path = "") =>
  companyCollectionRoute(companyId, `/notifications${path}`);

/**
 * The signed-in member's workflow notifications in a company: what reached
 * them from contract activity (a milestone to review, an invoice to certify,
 * a decision on their submission).
 */
export const notificationsApi = api
  .enhanceEndpoints({ addTagTypes: ["Notification"] })
  .injectEndpoints({
    endpoints: (builder) => ({
      getNotifications: builder.query<
        IPaginatedResponse<WorkflowNotification>,
        CompanyScope & NotificationListQuery
      >({
        query: ({ companyId, ...params }) => ({
          ...notifications(companyId),
          params,
        }),
        providesTags: [TAG],
      }),

      getNotificationUnreadCount: builder.query<
        NotificationUnreadCount,
        CompanyScope
      >({
        query: ({ companyId }) => notifications(companyId, "/unread-count"),
        providesTags: [TAG],
      }),

      markNotificationRead: builder.mutation<
        void,
        CompanyScope & { notificationId: string }
      >({
        query: ({ companyId, notificationId }) => ({
          ...notifications(
            companyId,
            `/${encodeURIComponent(notificationId)}/read`,
          ),
          method: "POST",
        }),
        invalidatesTags: (_r, error) => changed(error),
      }),

      markAllNotificationsRead: builder.mutation<void, CompanyScope>({
        query: ({ companyId }) => ({
          ...notifications(companyId, "/read-all"),
          method: "POST",
        }),
        invalidatesTags: (_r, error) => changed(error),
      }),
    }),
  });

export const {
  useGetNotificationsQuery,
  useGetNotificationUnreadCountQuery,
  useMarkNotificationReadMutation,
  useMarkAllNotificationsReadMutation,
} = notificationsApi;
