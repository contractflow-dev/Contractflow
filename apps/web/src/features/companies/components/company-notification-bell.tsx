"use client";

import Link from "next/link";
import {
  RiCalendarScheduleLine,
  RiCheckboxCircleLine,
  RiFileTextLine,
  RiMailCheckLine,
  RiNotification3Line,
  RiTaskLine,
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
  DropdownMenuItem,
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
import { notificationHref } from "@/features/notifications/notification-links";
import { useGetCompanyDashboardQuery } from "@/services/companiesApi";
import {
  useGetIncomingContractInvitationsQuery,
  type IncomingContractInvitation,
} from "@/services/contractApi";
import {
  useGetNotificationsQuery,
  useGetNotificationUnreadCountQuery,
  useMarkAllNotificationsReadMutation,
  useMarkNotificationReadMutation,
  type WorkflowNotification,
} from "@/services/notificationsApi";

/** Where the overview's "Invitations to contracts" card can be scrolled to. */
export const CONTRACT_INVITATIONS_ANCHOR = "contract-invitations";

/** How often open invitations are re-checked while the tab is in focus. */
const POLL_MS = 2 * 60 * 1000;

/** How often workflow notifications are re-checked while the tab is in focus. */
const WORKFLOW_POLL_MS = 60 * 1000;

/** How many workflow notifications the bell shows; the page has the rest. */
const BELL_LIMIT = 6;

/** The full list of the member's notifications. */
export const NOTIFICATIONS_HREF = "/dashboards/notifications";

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
 * What the bell lists for a company: things that need someone to act, built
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

/**
 * The bell's workflow notifications: unread ones asking the member to act
 * first, then other unread ones, then read ones, newest first within each.
 */
export function orderForBell(
  notifications: readonly WorkflowNotification[],
  limit = BELL_LIMIT,
): WorkflowNotification[] {
  const rank = (item: WorkflowNotification) =>
    item.readAt ? 2 : item.needsAction ? 0 : 1;
  return [...notifications]
    .sort((a, b) => rank(a) - rank(b) || b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit);
}

/**
 * The notification bell in the company workspace header. Every member gets
 * their workflow notifications (work waiting for them on contracts, and
 * decisions on what they submitted). Only company administrators can read
 * invitations and the dashboard, so only they get those items; members
 * aren't sent requests that would fail.
 */
export function CompanyNotificationBell({
  access,
}: {
  access: ICompanyAccessResponse;
}) {
  const companyId = access.company.id;
  const isAdmin = access.membership.canManageCompany;
  const timeZone = useUserTimeZone();
  const invitations = useGetIncomingContractInvitationsQuery(
    { companyId },
    { skip: !isAdmin, pollingInterval: POLL_MS, skipPollingIfUnfocused: true },
  );
  const dashboard = useGetCompanyDashboardQuery(
    { companyId },
    { skip: !isAdmin },
  );

  const polling = {
    pollingInterval: WORKFLOW_POLL_MS,
    skipPollingIfUnfocused: true,
  };
  const workflow = useGetNotificationsQuery(
    { companyId, page: 1, limit: 20 },
    polling,
  );
  const unread = useGetNotificationUnreadCountQuery({ companyId }, polling);
  const [markRead] = useMarkNotificationReadMutation();
  const [markAllRead, markingAll] = useMarkAllNotificationsReadMutation();

  const items = isAdmin
    ? buildCompanyNotifications({
        company: access.company,
        invitations: invitations.currentData ?? [],
        expiringContracts: dashboard.currentData?.expiringContracts ?? [],
        timeZone,
      })
    : [];
  const latest = orderForBell(workflow.currentData?.data ?? []);
  const unreadCount = unread.currentData?.unread ?? 0;
  const count = items.length + unreadCount;
  const shown = latest.length + items.length;
  const failed = Boolean(
    invitations.error || dashboard.error || workflow.error,
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        type="button"
        aria-label={
          count
            ? `Notifications, ${count} need${count === 1 ? "s" : ""} attention`
            : "Notifications"
        }
        className="relative grid size-8 shrink-0 place-items-center rounded-2xl border bg-background hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/30 focus-visible:outline-none data-popup-open:bg-muted"
      >
        <RiNotification3Line className="size-4" aria-hidden="true" />
        {count ? (
          <span
            aria-hidden="true"
            className="absolute -end-1.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[0.625rem] leading-none font-semibold text-primary-foreground tabular-nums"
          >
            {count > 9 ? "9+" : count}
          </span>
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-80 max-w-[calc(100vw-2rem)]"
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel className="text-sm font-semibold text-foreground">
            Notifications
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        {shown ? (
          <DropdownMenuGroup className="max-h-96 overflow-y-auto">
            {latest.map((notification) => (
              <DropdownMenuLinkItem
                key={notification.id}
                render={<Link href={notificationHref(notification)} />}
                onClick={() => {
                  if (!notification.readAt) {
                    void markRead({
                      companyId,
                      notificationId: notification.id,
                    });
                  }
                }}
                className="items-start gap-3 py-2"
              >
                {notification.needsAction ? (
                  <RiTaskLine
                    className="mt-0.5 text-primary"
                    aria-hidden="true"
                  />
                ) : (
                  <RiCheckboxCircleLine
                    className="mt-0.5 text-muted-foreground"
                    aria-hidden="true"
                  />
                )}
                <span className="min-w-0 flex-1">
                  <span
                    className={
                      notification.readAt
                        ? "block text-sm break-words text-muted-foreground"
                        : "block text-sm font-medium break-words"
                    }
                  >
                    {notification.title}
                    {notification.readAt ? null : (
                      <span className="sr-only"> (unread)</span>
                    )}
                  </span>
                  <span className="block text-xs break-words text-muted-foreground">
                    {notification.body}
                  </span>
                </span>
                {notification.readAt ? null : (
                  <span
                    aria-hidden="true"
                    className="mt-1.5 size-2 shrink-0 rounded-full bg-primary"
                  />
                )}
              </DropdownMenuLinkItem>
            ))}
            {items.map((item) => {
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
        ) : (
          <p className="px-2 py-3 text-sm text-muted-foreground">
            {failed
              ? "Notifications could not be loaded. Refresh the page to try again."
              : "You're all caught up."}
          </p>
        )}
        {shown && failed ? (
          <p className="px-2 pt-1 pb-2 text-xs text-muted-foreground">
            Some notifications could not be loaded.
          </p>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          {unreadCount ? (
            <DropdownMenuItem
              disabled={markingAll.isLoading}
              onClick={() => void markAllRead({ companyId })}
            >
              Mark all as read
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuLinkItem render={<Link href={NOTIFICATIONS_HREF} />}>
            View all notifications
          </DropdownMenuLinkItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
