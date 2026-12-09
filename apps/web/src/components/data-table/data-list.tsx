"use client";

import { Fragment, type ComponentProps, type ReactNode } from "react";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { DataPagination } from "@/components/pagination/data-pagination";
import { cn } from "@/lib/utils";
import { DataTableError } from "./data-table";

/**
 * The bordered, divided frame around a list of records (UI guide §7.3).
 * `DataList` below uses it; use it directly for a list that is always loaded
 * with its page (a record's attachments, people or findings).
 */
export function ListFrame({
  label,
  ordered = false,
  className,
  children,
}: {
  /** The list's accessible name, when no heading names it. */
  label?: string;
  /** An `<ol>`, for lists whose order means something, such as a history. */
  ordered?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const List = ordered ? "ol" : "ul";
  return (
    <List
      aria-label={label}
      data-slot="list-frame"
      className={cn("divide-y rounded-2xl border", className)}
    >
      {children}
    </List>
  );
}

/**
 * One row of a `ListFrame`: an optional icon, the title with its supporting
 * lines, and the row's actions on the right (below the text on phones).
 * Put anything else, such as a reason or a link, in `children` under the text.
 */
export function ListItem({
  icon,
  title,
  description,
  meta,
  actions,
  id,
  className,
  children,
}: {
  /** A decorative icon; mark it `aria-hidden`. */
  icon?: ReactNode;
  /** The record's name: plain text or its link. */
  title: ReactNode;
  /** Supporting text, such as a reference or summary. */
  description?: ReactNode;
  /** The smallest line, such as who did it and when. */
  meta?: ReactNode;
  /** At most one or two buttons; secondary ones go in a `DataTableRowActions` menu. */
  actions?: ReactNode;
  /** A deep-link target. */
  id?: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <li
      id={id}
      data-slot="list-item"
      className={cn(
        "flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-start sm:justify-between",
        className,
      )}
    >
      <div className="flex min-w-0 gap-3">
        {icon ? (
          <span className="mt-0.5 shrink-0 text-muted-foreground [&_svg]:size-5">
            {icon}
          </span>
        ) : null}
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-medium break-words">{title}</p>
          {description ? (
            <p className="text-sm leading-6 break-words text-muted-foreground">
              {description}
            </p>
          ) : null}
          {meta ? (
            <p className="text-xs break-words text-muted-foreground">{meta}</p>
          ) : null}
          {children}
        </div>
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
        </div>
      ) : null}
    </li>
  );
}

/**
 * Skeleton rows shaped like a `ListFrame`, shown on the first load only.
 * Announced once as `label`.
 */
export function DataListSkeleton({
  label,
  rows = 3,
}: {
  /** Announced while loading, such as "Loading activity…". */
  label: string;
  rows?: number;
}) {
  return (
    <div role="status" aria-label={label}>
      <span className="sr-only">{label}</span>
      <ul aria-hidden="true" className="divide-y rounded-2xl border">
        {Array.from({ length: rows }, (_, row) => (
          <li key={row} className="space-y-2 px-4 py-3">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-3 w-2/3" />
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * A loaded list of records in the shared standard (UI guide §7.3): the error
 * with Retry, the first-load skeleton, the empty state, or the rows in a
 * `ListFrame` with their pagination, in that order of precedence. The list
 * counterpart of `DataTable`, for records that read better as rows of text
 * than as columns, such as activity, invitations and upcoming items.
 *
 * The feature owns the items, their query, what each row says and does, and
 * what an empty list should say. Nothing here filters, sorts or pages in the
 * browser.
 */
export function DataList<TItem>({
  label,
  items,
  getItemKey,
  renderItem,
  ordered,
  isLoading = false,
  loadingLabel,
  skeletonRows,
  error,
  onRetry,
  empty,
  pagination,
}: {
  /** The list's accessible name, such as "Project activity". */
  label: string;
  items: readonly TItem[];
  getItemKey: (item: TItem) => string;
  /** One row, normally a `ListItem`. */
  renderItem: (item: TItem) => ReactNode;
  ordered?: boolean;
  /** The first load only; refetches keep the current items. */
  isLoading?: boolean;
  /** Announced while loading, such as "Loading activity…". */
  loadingLabel: string;
  skeletonRows?: number;
  /** A failed load's message. With it, the list shows the error, never rows. */
  error?: string | null;
  onRetry?: () => void;
  /** What to show without items: say whether nothing exists or nothing matches. */
  empty: ReactNode;
  pagination?: ComponentProps<typeof DataPagination>;
}) {
  if (error) {
    return <DataTableError message={error} onRetry={() => onRetry?.()} />;
  }
  if (isLoading) {
    return <DataListSkeleton label={loadingLabel} rows={skeletonRows} />;
  }
  if (!items.length) return <>{empty}</>;

  return (
    <div className="space-y-4">
      <ListFrame label={label} ordered={ordered}>
        {items.map((item) => (
          <Fragment key={getItemKey(item)}>{renderItem(item)}</Fragment>
        ))}
      </ListFrame>
      {pagination ? <DataPagination {...pagination} /> : null}
    </div>
  );
}
