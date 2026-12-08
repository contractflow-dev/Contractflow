"use client";

import Link from "next/link";
import { useState } from "react";
import { DEFAULT_PAGE_LIMIT } from "@contractflow/contracts-schema";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
  DataTable,
  DataTableEmpty,
  type DataTableColumn,
} from "@/components/data-table/data-table";
import { DataTableFilters } from "@/components/data-table/data-table-filters";
import { DataTableToolbar } from "@/components/data-table/data-table-toolbar";
import { ListCard } from "@/components/data-table/list-card";
import { PageHeader } from "@/components/page-header/page-header";
import { TONE_VARIANT } from "@/components/status-badge/status-badge";
import { useUserTimeZone } from "@/hooks/use-user-time-zone";
import { getApiErrorMessage } from "@/lib/apiError";
import { formatDateTime } from "@/lib/format";
import {
  useGetNotificationsQuery,
  useGetNotificationUnreadCountQuery,
  useMarkAllNotificationsReadMutation,
  useMarkNotificationReadMutation,
  type WorkflowNotification,
} from "@/services/notificationsApi";
import { notificationHref } from "./notification-links";

/**
 * The signed-in member's notifications in the company, newest first: work
 * waiting for them on contracts and decisions on what they submitted.
 * Opening one marks it read.
 */
export function NotificationsList({ companyId }: { companyId: string }) {
  const timeZone = useUserTimeZone();
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(DEFAULT_PAGE_LIMIT);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const { currentData, error, isFetching, isLoading, refetch } =
    useGetNotificationsQuery({
      companyId,
      page,
      limit,
      ...(unreadOnly ? { unread: true } : {}),
    });
  const unread = useGetNotificationUnreadCountQuery({ companyId });
  const [markRead] = useMarkNotificationReadMutation();
  const [markAllRead, markingAll] = useMarkAllNotificationsReadMutation();
  const unreadCount = unread.currentData?.unread ?? 0;

  const open = (notification: WorkflowNotification) => {
    if (!notification.readAt) {
      void markRead({ companyId, notificationId: notification.id });
    }
  };
  const titleLink = (notification: WorkflowNotification) => (
    <Link
      href={notificationHref(notification)}
      onClick={() => open(notification)}
      className={
        notification.readAt
          ? "break-words text-primary underline-offset-4 hover:underline"
          : "font-medium break-words text-primary underline-offset-4 hover:underline"
      }
    >
      {notification.title}
    </Link>
  );
  const state = (notification: WorkflowNotification) =>
    notification.readAt ? (
      <Badge variant={TONE_VARIANT.neutral}>Read</Badge>
    ) : notification.needsAction ? (
      <Badge variant={TONE_VARIANT.warning}>Needs action</Badge>
    ) : (
      <Badge variant={TONE_VARIANT.info}>New</Badge>
    );

  const columns: ReadonlyArray<DataTableColumn<WorkflowNotification>> = [
    {
      id: "title",
      header: "Notification",
      wrap: true,
      cell: (notification) => (
        <div className="space-y-0.5">
          {titleLink(notification)}
          <p className="text-sm break-words text-muted-foreground">
            {notification.body}
          </p>
        </div>
      ),
    },
    {
      id: "contract",
      header: "Contract",
      hideBelow: "md",
      cell: (notification) => notification.contractReference,
    },
    {
      id: "state",
      header: "Status",
      cell: state,
    },
    {
      id: "received",
      header: "Received",
      hideBelow: "lg",
      cell: (notification) => (
        <span className="text-muted-foreground">
          {formatDateTime(notification.createdAt, { timeZone })}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="Notifications" />

      <ListCard
        title="Your notifications"
        description={
          unreadCount
            ? `${unreadCount} unread. Work waiting for you on your contracts, and decisions on what you submitted.`
            : "Work waiting for you on your contracts, and decisions on what you submitted."
        }
        action={
          unreadCount ? (
            <Button
              type="button"
              variant="outline"
              disabled={markingAll.isLoading}
              onClick={() => void markAllRead({ companyId })}
            >
              Mark all as read
            </Button>
          ) : null
        }
      >
        <div className="space-y-3">
          <DataTableToolbar>
            <DataTableFilters
              label="notifications"
              fields={[
                {
                  kind: "select",
                  id: "unread",
                  label: "Show",
                  value: unreadOnly ? "unread" : "",
                  options: [
                    { value: "", label: "All notifications" },
                    { value: "unread", label: "Unread only" },
                  ],
                },
              ]}
              onApply={(next) => {
                setUnreadOnly(next.unread === "unread");
                setPage(1);
              }}
            />
          </DataTableToolbar>

          <DataTable
            label="Notifications"
            columns={columns}
            rows={currentData?.data ?? []}
            getRowKey={(notification) => notification.id}
            isLoading={isLoading || (isFetching && !currentData)}
            loadingLabel="Loading notifications…"
            skeletonRows={4}
            error={
              error
                ? getApiErrorMessage(error, "Unable to load notifications.")
                : null
            }
            onRetry={() => void refetch()}
            renderCard={(notification) => (
              <>
                <div className="flex items-start justify-between gap-3">
                  {titleLink(notification)}
                  <span className="shrink-0">{state(notification)}</span>
                </div>
                <p className="text-sm break-words text-muted-foreground">
                  {notification.body}
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatDateTime(notification.createdAt, { timeZone })}
                </p>
              </>
            )}
            empty={
              <DataTableEmpty
                title={
                  unreadOnly
                    ? "No unread notifications"
                    : "No notifications yet"
                }
                description={
                  unreadOnly
                    ? "You're all caught up."
                    : "When a milestone, variation, invoice, payment or HSE record needs you, or a decision is made on something you submitted, it appears here."
                }
                action={
                  unreadOnly ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setUnreadOnly(false);
                        setPage(1);
                      }}
                    >
                      Show all notifications
                    </Button>
                  ) : null
                }
              />
            }
            pagination={
              currentData
                ? {
                    meta: currentData.meta,
                    itemLabel: "notifications",
                    isFetching,
                    onPageChange: setPage,
                    onPageSizeChange: (next) => {
                      setLimit(next);
                      setPage(1);
                    },
                  }
                : undefined
            }
          />
        </div>
      </ListCard>
    </div>
  );
}
