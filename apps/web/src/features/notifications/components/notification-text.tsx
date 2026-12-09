import type { NotificationItem } from "@contractflow/contracts-schema";
import { cn } from "@/lib/utils";
import { formatDateTime, formatRelativeTime } from "@/lib/format";

/**
 * A notification's words, as the bell and the Notifications page show them:
 * a dot and heavier title while unread, the record's summary, and when it
 * happened. "Unread" is also said in words, not by the dot alone.
 */
export function NotificationText({
  notification,
  timeZone,
  now,
}: {
  notification: NotificationItem;
  timeZone?: string;
  now?: Date;
}) {
  const unread = notification.readAt === null;
  return (
    <span className="flex min-w-0 items-start gap-2">
      <span
        aria-hidden="true"
        className={cn(
          "mt-1.5 size-2 shrink-0 rounded-full",
          unread ? "bg-primary" : "bg-transparent",
        )}
      />
      <span className="min-w-0 space-y-0.5">
        <span
          className={cn(
            "block text-sm break-words",
            unread ? "font-semibold" : "font-medium",
          )}
        >
          {unread ? <span className="sr-only">Unread: </span> : null}
          {notification.title}
        </span>
        <span className="block text-xs break-words text-muted-foreground">
          {notification.body}
        </span>
        <time
          dateTime={notification.createdAt}
          title={formatDateTime(notification.createdAt, { timeZone })}
          className="block text-xs text-muted-foreground"
        >
          {formatRelativeTime(notification.createdAt, { now })}
        </time>
      </span>
    </span>
  );
}
