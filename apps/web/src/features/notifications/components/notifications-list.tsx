"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@workspace/ui/components/button";
import { Skeleton } from "@workspace/ui/components/skeleton";
import {
  DataTableEmpty,
  DataTableError,
} from "@/components/data-table/data-table";
import { ListCard } from "@/components/data-table/list-card";
import { DataPagination } from "@/components/pagination/data-pagination";
import { PageHeader } from "@/components/page-header/page-header";
import { useKeepPageInRange, usePagination } from "@/hooks/use-pagination";
import { useUserTimeZone } from "@/hooks/use-user-time-zone";
import { getApiErrorMessage } from "@/lib/apiError";
import { cn } from "@/lib/utils";
import {
  useGetNotificationsQuery,
  useGetUnreadNotificationCountQuery,
  useMarkAllNotificationsReadMutation,
  useMarkNotificationReadMutation,
} from "@/services/notificationsApi";
import { notificationHref } from "../notification-links";
import { NotificationText } from "./notification-text";

export type NotificationFilter = "unread" | "all";

const FILTERS: Array<{ id: NotificationFilter; label: string }> = [
  { id: "unread", label: "Unread" },
  { id: "all", label: "All" },
];

/**
 * The signed-in person's notifications in this company, newest first.
 * Unread ones by default; opening one marks it read.
 */
export function NotificationsList({
  companyId,
  initialFilter = "unread",
}: {
  companyId: string;
  initialFilter?: NotificationFilter;
}) {
  const timeZone = useUserTimeZone();
  const pagination = usePagination(20);
  const [filter, setFilterState] = useFilter(
    initialFilter,
    pagination.resetPage,
  );
  const list = useGetNotificationsQuery({
    companyId,
    page: pagination.page,
    limit: pagination.limit,
    unread: filter === "unread",
  });
  const unreadCount = useGetUnreadNotificationCountQuery({ companyId });
  const [markRead] = useMarkNotificationReadMutation();
  const [markAllRead, markingAll] = useMarkAllNotificationsReadMutation();
  useKeepPageInRange(list.currentData?.meta, pagination.setPage);

  const unread = unreadCount.currentData?.count ?? 0;
  const items = list.currentData?.data ?? [];
  const firstLoad = list.isLoading || (list.isFetching && !list.currentData);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Notifications"
        description="What needs you, and what was decided on your work, across your contracts."
        actions={
          unread > 0 ? (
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
      />

      <ListCard
        title="Your notifications"
        description={
          unread === 1
            ? "1 unread notification."
            : `${unread} unread notifications.`
        }
        action={
          <div
            role="group"
            aria-label="Show"
            className="inline-flex rounded-xl border bg-muted/40 p-0.5"
          >
            {FILTERS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-pressed={filter === id}
                onClick={() => setFilterState(id)}
                className={cn(
                  "rounded-lg px-3 py-1 text-sm font-medium text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/30 focus-visible:outline-none",
                  filter === id && "bg-background text-foreground shadow-xs",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        }
      >
        {list.error ? (
          <DataTableError
            message={getApiErrorMessage(
              list.error,
              "Unable to load your notifications.",
            )}
            onRetry={() => void list.refetch()}
          />
        ) : firstLoad ? (
          <div role="status" aria-label="Loading notifications…">
            <span className="sr-only">Loading notifications…</span>
            <ul aria-hidden="true" className="divide-y rounded-2xl border">
              {[0, 1, 2].map((row) => (
                <li key={row} className="space-y-2 px-4 py-3">
                  <Skeleton className="h-4 w-2/5" />
                  <Skeleton className="h-3 w-3/4" />
                </li>
              ))}
            </ul>
          </div>
        ) : items.length === 0 ? (
          <DataTableEmpty
            title={
              filter === "unread"
                ? "You're all caught up"
                : "No notifications yet"
            }
            description={
              filter === "unread"
                ? "New notifications appear here, and on the bell at the top of the page."
                : "When work is submitted for you to decide, your own work is decided, or you're given a role, it appears here."
            }
          />
        ) : (
          <div className="space-y-4">
            <ul
              aria-label="Notifications"
              className="divide-y rounded-2xl border"
            >
              {items.map((notification) => {
                const isUnread = notification.readAt === null;
                return (
                  <li
                    key={notification.id}
                    className={cn(
                      "flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:justify-between",
                      isUnread && "bg-primary/5",
                    )}
                  >
                    <Link
                      href={notificationHref(notification)}
                      onClick={() => {
                        if (isUnread) {
                          void markRead({
                            companyId,
                            notificationId: notification.id,
                          });
                        }
                      }}
                      className="min-w-0 rounded-lg focus-visible:ring-3 focus-visible:ring-ring/30 focus-visible:outline-none"
                    >
                      <NotificationText
                        notification={notification}
                        timeZone={timeZone}
                      />
                    </Link>
                    {isUnread ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="shrink-0 self-start ps-4 sm:ps-2.5"
                        aria-label={`Mark as read: ${notification.title}`}
                        onClick={() =>
                          void markRead({
                            companyId,
                            notificationId: notification.id,
                          })
                        }
                      >
                        Mark as read
                      </Button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            {list.currentData ? (
              <DataPagination
                meta={list.currentData.meta}
                itemLabel="notifications"
                isFetching={list.isFetching}
                onPageChange={pagination.setPage}
                onPageSizeChange={pagination.setLimit}
              />
            ) : null}
          </div>
        )}
      </ListCard>
    </div>
  );
}

/** The Unread / All choice; a new choice starts from the first page. */
function useFilter(
  initial: NotificationFilter,
  resetPage: () => void,
): [NotificationFilter, (next: NotificationFilter) => void] {
  const [filter, setFilter] = useState(initial);
  return [
    filter,
    (next) => {
      if (next === filter) return;
      setFilter(next);
      resetPage();
    },
  ];
}
