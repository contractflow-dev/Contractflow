"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  RiCalendarScheduleLine,
  RiFileTextLine,
  RiMailCheckLine,
  RiNotification3Line,
  type RemixiconComponentType,
} from "@remixicon/react";
import type {
  ICompanyAccessResponse,
  ICompanyDashboardContract,
} from "@contractflow/contracts-schema";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuLinkItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import { useUserTimeZone } from "@/hooks/use-user-time-zone";
import {
  daysUntilCalendarDate,
  formatDate,
  humanizeEnumValue,
} from "@/lib/format";
import { NotificationText } from "@/features/notifications/components/notification-text";
import {
  NOTIFICATIONS_PATH,
  notificationHref,
} from "@/features/notifications/notification-links";
import { useGetCompanyDashboardQuery } from "@/services/companiesApi";
import {
  notificationsApi,
  useGetNotificationsQuery,
  useGetUnreadNotificationCountQuery,
  useMarkAllNotificationsReadMutation,
  useMarkNotificationReadMutation,
} from "@/services/notificationsApi";
import { useAppDispatch } from "@/store/hooks";
import {
  useGetIncomingContractInvitationsQuery,
  type IncomingContractInvitation,
} from "@/services/contractApi";

/** Where the overview's "Invitations to contracts" card can be scrolled to. */
export const CONTRACT_INVITATIONS_ANCHOR = "contract-invitations";

/** How often open invitations are re-checked while the tab is in focus. */
const POLL_MS = 2 * 60 * 1000;

export interface CompanyNotification {
  id: string;
  kind: "invitation" | "verification" | "expiring";
  title: string;
  detail: string;
  href: string;
}

const KIND_ICON: Record<CompanyNotification["kind"], RemixiconComponentType> = {
  invitation: RiFileTextLine,
  verification: RiMailCheckLine,
  expiring: RiCalendarScheduleLine,
};

function endsIn(days: number | null): string {
  if (days === null) return "End date not available";
  if (days < 0) return "Ended";
  if (days === 0) return "Ends today";
  if (days === 1) return "Ends tomorrow";
  return `Ends in ${days} days`;
}

/**
 * The bell's reminders for a company: things that need someone to act, built
 * from data the API already serves. Each item disappears once it is dealt
 * with, so there is no separate read state. Invitations come first because
 * they expire; then email verification, which blocks new invitations; then
 * contracts ending soon.
 */
export function buildCompanyNotifications({
  company,
  invitations,
  expiringContracts,
  timeZone,
  now = new Date(),
}: {
  company: Pick<ICompanyAccessResponse["company"], "email" | "verifiedAt">;
  invitations: readonly IncomingContractInvitation[];
  expiringContracts: readonly ICompanyDashboardContract[];
  timeZone?: string;
  now?: Date;
}): CompanyNotification[] {
  const items: CompanyNotification[] = invitations.map((invitation) => ({
    id: `invitation:${invitation.id}`,
    kind: "invitation",
    title: `${invitation.invitingCompanyName} invited you to ${invitation.contractReference}`,
    detail: `${invitation.contractTitle} · as ${humanizeEnumValue(invitation.partyType)} · expires ${formatDate(invitation.expiresAt, { timeZone })}`,
    href: `/dashboards#${CONTRACT_INVITATIONS_ANCHOR}`,
  }));

  if (!company.verifiedAt) {
    items.push({
      id: "verification",
      kind: "verification",
      title: "Verify your company email",
      detail: `Other companies can't invite you to contracts until ${company.email} is verified.`,
      href: "/dashboards/profile",
    });
  }

  for (const contract of expiringContracts) {
    items.push({
      id: `expiring:${contract.id}`,
      kind: "expiring",
      title: `${contract.referenceNumber} ${endsIn(daysUntilCalendarDate(contract.endDate, now)).toLowerCase()}`,
      detail: contract.title,
      href: `/dashboards/contracts/${encodeURIComponent(contract.id)}`,
    });
  }

  return items;
}

/** How many stored notifications the bell previews. */
const PREVIEW_LIMIT = 5;
/** How often the unread count is re-checked while the tab is in focus. */
const COUNT_POLL_MS = 60 * 1000;

/**
 * The notification bell in the company workspace header, for every member.
 *
 * - **Notifications** are the stored ones (`/api/company/notifications`):
 *   the newest few, unread ones marked. Opening one marks it read. Their
 *   unread count is polled, and the list refreshes when it grows.
 * - **Reminders** are worked out from data the API already serves and go
 *   away once dealt with: invitations to contracts, verifying the company
 *   email, contracts ending soon. Only administrators can read that data,
 *   so members get no reminders instead of failed requests.
 *
 * The badge counts unread notifications and reminders together.
 */
export function CompanyNotificationBell({
  access,
}: {
  access: ICompanyAccessResponse;
}) {
  const companyId = access.company.id;
  const isAdmin = access.membership.canManageCompany;
  const timeZone = useUserTimeZone();
  const dispatch = useAppDispatch();

  const unreadCount = useGetUnreadNotificationCountQuery(
    { companyId },
    { pollingInterval: COUNT_POLL_MS, skipPollingIfUnfocused: true },
  );
  const recent = useGetNotificationsQuery({
    companyId,
    page: 1,
    limit: PREVIEW_LIMIT,
  });
  const [markRead] = useMarkNotificationReadMutation();
  const [markAllRead, markingAll] = useMarkAllNotificationsReadMutation();

  const invitations = useGetIncomingContractInvitationsQuery(
    { companyId },
    { skip: !isAdmin, pollingInterval: POLL_MS, skipPollingIfUnfocused: true },
  );
  const dashboard = useGetCompanyDashboardQuery(
    { companyId },
    { skip: !isAdmin },
  );

  const reminders = isAdmin
    ? buildCompanyNotifications({
        company: access.company,
        invitations: invitations.currentData ?? [],
        expiringContracts: dashboard.currentData?.expiringContracts ?? [],
        timeZone,
      })
    : [];
  const notifications = recent.currentData?.data ?? [];
  const unread = unreadCount.currentData?.count ?? 0;
  const total = unread + reminders.length;
  const remindersFailed = Boolean(invitations.error || dashboard.error);
  const notificationsFailed = Boolean(recent.error);

  // New notifications arrived: refresh the preview and say so once.
  const [announcement, setAnnouncement] = useState("");
  const previousUnread = useRef<number | null>(null);
  useEffect(() => {
    if (!unreadCount.currentData) return;
    const previous = previousUnread.current;
    previousUnread.current = unread;
    if (previous !== null && unread > previous) {
      dispatch(
        notificationsApi.util.invalidateTags([
          { type: "Notification", id: "LIST" },
        ]),
      );
      setAnnouncement(
        unread === 1
          ? "You have 1 unread notification."
          : `You have ${unread} unread notifications.`,
      );
    }
  }, [unread, unreadCount.currentData, dispatch]);

  return (
    <>
      <span role="status" aria-live="polite" className="sr-only">
        {announcement}
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger
          type="button"
          aria-label={bellLabel(unread, reminders.length)}
          className="relative grid size-8 shrink-0 place-items-center rounded-2xl border bg-background hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/30 focus-visible:outline-none data-popup-open:bg-muted"
        >
          <RiNotification3Line className="size-4" aria-hidden="true" />
          {total ? (
            <span
              aria-hidden="true"
              className="absolute -end-1.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[0.625rem] leading-none font-semibold text-primary-foreground tabular-nums"
            >
              {total > 9 ? "9+" : total}
            </span>
          ) : null}
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="w-96 max-w-[calc(100vw-2rem)]"
        >
          <div className="flex items-center justify-between gap-2 px-2 py-1.5">
            <p className="text-sm font-semibold">Notifications</p>
            {unread > 0 ? (
              <button
                type="button"
                disabled={markingAll.isLoading}
                onClick={() => void markAllRead({ companyId })}
                className="rounded-lg px-1.5 py-0.5 text-xs font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/30 focus-visible:outline-none disabled:opacity-50"
              >
                Mark all as read
              </button>
            ) : null}
          </div>
          <DropdownMenuSeparator />

          <div className="max-h-[min(28rem,70vh)] overflow-y-auto">
            {notifications.length ? (
              <DropdownMenuGroup>
                {notifications.map((notification) => (
                  <DropdownMenuLinkItem
                    key={notification.id}
                    render={<Link href={notificationHref(notification)} />}
                    className="items-start py-2"
                    onClick={() => {
                      if (notification.readAt === null) {
                        void markRead({
                          companyId,
                          notificationId: notification.id,
                        });
                      }
                    }}
                  >
                    <NotificationText
                      notification={notification}
                      timeZone={timeZone}
                    />
                  </DropdownMenuLinkItem>
                ))}
              </DropdownMenuGroup>
            ) : (
              <p className="px-2 py-3 text-sm text-muted-foreground">
                {notificationsFailed
                  ? "Notifications could not be loaded. Refresh the page to try again."
                  : recent.isLoading
                    ? "Loading notifications…"
                    : reminders.length
                      ? "No new notifications."
                      : "You're all caught up."}
              </p>
            )}

            {reminders.length ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
                    Reminders
                  </DropdownMenuLabel>
                  {reminders.map((item) => {
                    const Icon = KIND_ICON[item.kind];
                    return (
                      <DropdownMenuLinkItem
                        key={item.id}
                        render={<Link href={item.href} />}
                        className="items-start gap-3 py-2"
                      >
                        <Icon
                          className="mt-0.5 text-muted-foreground"
                          aria-hidden="true"
                        />
                        <span className="min-w-0">
                          <span className="block text-sm font-medium break-words">
                            {item.title}
                          </span>
                          <span className="block text-xs break-words text-muted-foreground">
                            {item.detail}
                          </span>
                        </span>
                      </DropdownMenuLinkItem>
                    );
                  })}
                </DropdownMenuGroup>
              </>
            ) : null}
            {remindersFailed ? (
              <p className="px-2 pt-1 pb-2 text-xs text-muted-foreground">
                Some reminders could not be loaded.
              </p>
            ) : null}
          </div>

          <DropdownMenuSeparator />
          <DropdownMenuLinkItem
            render={<Link href={NOTIFICATIONS_PATH} />}
            className="justify-center text-sm font-medium text-primary"
          >
            See all notifications
          </DropdownMenuLinkItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

/** The bell's name for screen readers, with what is waiting. */
export function bellLabel(unread: number, reminders: number): string {
  const parts = [
    unread ? `${unread} unread` : null,
    reminders ? `${reminders} reminder${reminders === 1 ? "" : "s"}` : null,
  ].filter(Boolean);
  return parts.length ? `Notifications, ${parts.join(", ")}` : "Notifications";
}
