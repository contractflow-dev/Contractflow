import type {
  IPaginatedResponse,
  NotificationItem,
  NotificationUnreadCount,
} from "@contractflow/contracts-schema";
import { api, companyRoute } from "./api";

export type { NotificationItem };

export interface NotificationListArgs {
  companyId: string;
  page: number;
  limit: number;
  /** Only unread notifications. */
  unread?: boolean;
}

const LIST = { type: "Notification" as const, id: "LIST" };
const COUNT = { type: "Notification" as const, id: "COUNT" };

/**
 * The signed-in person's own notifications in a company
 * (`/api/company/notifications`). Marking read refreshes every list and the
 * unread count.
 */
export const notificationsApi = api.injectEndpoints({
  endpoints: (builder) => ({
    getNotifications: builder.query<
      IPaginatedResponse<NotificationItem>,
      NotificationListArgs
    >({
      query: ({ companyId, page, limit, unread }) => ({
        ...companyRoute(companyId, "/notifications"),
        params: { page, limit, ...(unread ? { unread: "true" } : {}) },
      }),
      providesTags: [LIST],
    }),

    getUnreadNotificationCount: builder.query<
      NotificationUnreadCount,
      { companyId: string }
    >({
      query: ({ companyId }) =>
        companyRoute(companyId, "/notifications/unread-count"),
      providesTags: [COUNT],
    }),

    markNotificationRead: builder.mutation<
      void,
      { companyId: string; notificationId: string }
    >({
      query: ({ companyId, notificationId }) => ({
        ...companyRoute(
          companyId,
          `/notifications/${encodeURIComponent(notificationId)}/read`,
        ),
        method: "POST",
      }),
      invalidatesTags: [LIST, COUNT],
    }),

    markAllNotificationsRead: builder.mutation<void, { companyId: string }>({
      query: ({ companyId }) => ({
        ...companyRoute(companyId, "/notifications/read-all"),
        method: "POST",
      }),
      invalidatesTags: [LIST, COUNT],
    }),
  }),
});

export const {
  useGetNotificationsQuery,
  useGetUnreadNotificationCountQuery,
  useMarkNotificationReadMutation,
  useMarkAllNotificationsReadMutation,
} = notificationsApi;
