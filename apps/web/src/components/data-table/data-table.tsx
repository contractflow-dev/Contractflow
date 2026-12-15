"use client";

import { useState, type ComponentProps, type ReactNode } from "react";
import {
  RiArrowDownLine,
  RiArrowUpDownLine,
  RiArrowUpLine,
  RiMore2Fill,
} from "@remixicon/react";
import { Alert, AlertDescription } from "@workspace/ui/components/alert";
import { Button, buttonVariants } from "@workspace/ui/components/button";
import { Checkbox } from "@workspace/ui/components/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@workspace/ui/components/empty";
import { Skeleton } from "@workspace/ui/components/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table";
import { DataPagination } from "@/components/pagination/data-pagination";
import { cn } from "@/lib/utils";

/**
 * The bordered, rounded frame around the `Table` primitives, named for
 * assistive technology. `DataTable` below uses it; use it directly only for a
 * table whose layout the column configuration can't express.
 */
export function DataTableFrame({
  label,
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof Table>, "aria-label"> & {
  /** The table's accessible name, such as "Contracts". */
  label: string;
}) {
  return (
    <div
      data-slot="data-table"
      className={cn("overflow-hidden rounded-xl border bg-card", className)}
    >
      <Table aria-label={label} {...props}>
        {children}
      </Table>
    </div>
  );
}

export type SortDirection = "asc" | "desc";

/**
 * A column header that sorts the table. Use it only for columns the API can
 * sort by. The header carries `aria-sort`, so its state is announced with
 * the column; the button inside makes it keyboard operable.
 */
export function SortableTableHead({
  label,
  direction,
  onSort,
  align = "start",
  className,
}: {
  label: string;
  /** The current direction when the table is sorted by this column. */
  direction: SortDirection | null;
  onSort: () => void;
  align?: "start" | "end";
  className?: string;
}) {
  const Icon =
    direction === "asc"
      ? RiArrowUpLine
      : direction === "desc"
        ? RiArrowDownLine
        : RiArrowUpDownLine;
  return (
    <TableHead
      aria-sort={
        direction === "asc"
          ? "ascending"
          : direction === "desc"
            ? "descending"
            : "none"
      }
      className={cn(align === "end" && "text-end", className)}
    >
      <button
        type="button"
        onClick={onSort}
        className={cn(
          "-mx-1.5 inline-flex items-center gap-1 rounded-lg px-1.5 py-1 font-semibold outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/30",
          align === "end" && "flex-row-reverse",
        )}
      >
        {label}
        <Icon
          aria-hidden="true"
          className={cn(
            "size-3.5 shrink-0",
            direction ? "text-foreground" : "text-muted-foreground",
          )}
        />
      </button>
    </TableHead>
  );
}

/** A header cell for the row-actions column: right aligned, named for screen readers. */
export function ActionsTableHead() {
  return (
    <TableHead className="w-0 text-end">
      <span className="sr-only">Actions</span>
    </TableHead>
  );
}

/**
 * A row's secondary actions behind a three-dot menu. Pass only the items the
 * user's permissions allow; the API still decides. Put any destructive item
 * behind a confirmation.
 */
export function DataTableRowActions({
  label,
  children,
}: {
  /** Names the menu and its row, such as "Actions for CTR-001". */
  label: string;
  children: ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        type="button"
        aria-label={label}
        className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
      >
        <RiMore2Fill aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-48">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Skeleton rows shaped like the table (and cards on phones), shown on the
 * first load only. Announced once as `label`.
 */
export function DataTableSkeleton({
  label,
  columns,
  rows = 5,
}: {
  /** Announced while loading, such as "Loading contracts…". */
  label: string;
  /** The table's column headings, so the layout doesn't shift on load. */
  columns: readonly string[];
  rows?: number;
}) {
  return (
    <div role="status" aria-label={label}>
      <span className="sr-only">{label}</span>
      <ul aria-hidden="true" className="space-y-3 md:hidden">
        {Array.from({ length: rows }, (_, row) => (
          <li key={row} className="space-y-2 rounded-xl border p-4">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3 w-1/3" />
            <Skeleton className="h-3 w-full" />
          </li>
        ))}
      </ul>
      <div
        aria-hidden="true"
        className="hidden overflow-hidden rounded-xl border md:block"
      >
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              {columns.map((column, index) => (
                <TableHead key={`${column}-${index}`}>{column}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: rows }, (_, row) => (
              <TableRow key={row} className="hover:bg-transparent">
                {columns.map((column, index) => (
                  <TableCell key={`${column}-${index}`}>
                    <Skeleton className="h-4 w-full max-w-32" />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

/**
 * The table's empty state: either nothing exists yet, or nothing matches the
 * search and filters. Say which, and offer the relevant action.
 */
export function DataTableEmpty({
  title,
  description,
  action,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Empty className="gap-4 rounded-xl border px-6 py-10">
      <EmptyHeader className="max-w-md">
        <EmptyTitle className="text-base">{title}</EmptyTitle>
        {description ? (
          <EmptyDescription className="leading-6">
            {description}
          </EmptyDescription>
        ) : null}
      </EmptyHeader>
      {action ? <EmptyContent>{action}</EmptyContent> : null}
    </Empty>
  );
}

/** A failed load: the message and a Retry, never an empty table. */
export function DataTableError({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <Alert variant="destructive">
      <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
        <span>{message}</span>
        <Button type="button" variant="outline" onClick={onRetry}>
          Retry
        </Button>
      </AlertDescription>
    </Alert>
  );
}

/** Hides a lower-priority column below a width (static classes for Tailwind). */
const HIDE_BELOW = {
  sm: "hidden sm:table-cell",
  md: "hidden md:table-cell",
  lg: "hidden lg:table-cell",
} as const;

/** One column of a `DataTable`, defined by the feature that owns the data. */
export interface DataTableColumn<TRow> {
  /** Stable identifier; also what `sort.onSort` receives. */
  id: string;
  header: string;
  cell: (row: TRow) => ReactNode;
  /** Money, percentages and counts: right aligned, in tabular figures. */
  numeric?: boolean;
  /** Only for columns the API can sort by; the feature maps the id. */
  sortable?: boolean;
  /** Long text such as names, emails and addresses wraps instead of widening the table. */
  wrap?: boolean;
  /** A lower-priority column, hidden below this width. */
  hideBelow?: keyof typeof HIDE_BELOW;
  /** Extra cell classes, such as a minimum width. */
  className?: string;
}

/**
 * Ticking rows to act on them together. The screen using the table holds
 * the selection (by row key) and decides when to clear it, for example when
 * the page or filters change.
 */
export interface DataTableSelection<TRow> {
  /** Keys of the ticked rows. */
  selected: ReadonlySet<string>;
  onChange: (selected: Set<string>) => void;
  /** Names a row's checkbox for assistive technology, such as "Select CF-001". */
  rowLabel: (row: TRow) => string;
  /**
   * Rows shown ticked but locked, such as contracts already in the group:
   * they are never part of `selected`.
   */
  isLocked?: (row: TRow) => boolean;
}

export interface DataTableSort {
  /** The column the rows are sorted by, if it is one of the table's. */
  columnId: string | null;
  direction: SortDirection;
  onSort: (columnId: string) => void;
}

/**
 * A data table from a column configuration: the table itself (and, with
 * `renderCard`, a card list below md instead), its loading skeleton, error
 * with Retry, empty state, row actions and pagination, in the shared
 * standard (UI guide §7.3).
 *
 * The feature owns everything with meaning: the rows and their query, the
 * columns, which of them sort and how that maps to the API, the actions a
 * user may see, and what an empty table should say. Nothing here filters,
 * sorts or pages in the browser.
 */
export function DataTable<TRow>({
  label,
  columns,
  rows,
  getRowKey,
  getRowProps,
  sort,
  rowActions,
  renderCard,
  selection,
  isLoading = false,
  loadingLabel,
  skeletonRows,
  error,
  onRetry,
  empty,
  pagination,
}: {
  /** The table's accessible name, such as "Contracts". */
  label: string;
  columns: ReadonlyArray<DataTableColumn<TRow>>;
  rows: readonly TRow[];
  getRowKey: (row: TRow) => string;
  /** Per-row attributes, such as a deep-link `id` and its highlight. */
  getRowProps?: (row: TRow) => { id?: string; className?: string };
  sort?: DataTableSort;
  /** A row's actions, normally a `DataTableRowActions` menu; omit for none. */
  rowActions?: (row: TRow) => ReactNode;
  /**
   * A row as a card on phones. Omit to keep one table at every width (for
   * example when rows are deep-link targets) and use `hideBelow` instead.
   */
  renderCard?: (row: TRow) => ReactNode;
  /** Adds a checkbox to every row (and card), and one for the page. */
  selection?: DataTableSelection<TRow>;
  /** The first load only; refetches keep the current rows. */
  isLoading?: boolean;
  /** Announced while loading, such as "Loading contracts…". */
  loadingLabel: string;
  skeletonRows?: number;
  /** A failed load's message. With it, the table shows the error, never rows. */
  error?: string | null;
  onRetry?: () => void;
  /** What to show without rows: say whether nothing exists or nothing matches. */
  empty: ReactNode;
  pagination?: ComponentProps<typeof DataPagination>;
}) {
  // The last row ticked or unticked, from which shift-click ticks a range.
  const [anchor, setAnchor] = useState<string | null>(null);
  if (error) {
    return <DataTableError message={error} onRetry={() => onRetry?.()} />;
  }
  if (isLoading) {
    return (
      <DataTableSkeleton
        label={loadingLabel}
        columns={[
          ...(selection ? [""] : []),
          ...columns.map((column) => column.header),
          ...(rowActions ? [""] : []),
        ]}
        rows={skeletonRows}
      />
    );
  }
  if (!rows.length) return <>{empty}</>;

  const pick = selection
    ? rowPicker(selection, rows, getRowKey, { anchor, setAnchor })
    : null;

  return (
    <div className="space-y-4">
      {renderCard ? (
        <ul aria-label={label} className="divide-y rounded-xl border md:hidden">
          {rows.map((row) => (
            <li
              key={getRowKey(row)}
              className={cn("p-4", pick ? "flex gap-3" : "space-y-2")}
            >
              {pick ? (
                <>
                  <div className="pt-0.5">{pick.checkbox(row)}</div>
                  <div className="min-w-0 flex-1 space-y-2">
                    {renderCard(row)}
                  </div>
                </>
              ) : (
                renderCard(row)
              )}
            </li>
          ))}
        </ul>
      ) : null}
      <DataTableFrame
        label={label}
        className={renderCard ? "hidden md:block" : undefined}
      >
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            {pick ? (
              <TableHead className="w-10">{pick.pageCheckbox}</TableHead>
            ) : null}
            {columns.map((column) => {
              const hidden = column.hideBelow
                ? HIDE_BELOW[column.hideBelow]
                : undefined;
              return column.sortable && sort ? (
                <SortableTableHead
                  key={column.id}
                  label={column.header}
                  align={column.numeric ? "end" : "start"}
                  className={hidden}
                  direction={
                    sort.columnId === column.id ? sort.direction : null
                  }
                  onSort={() => sort.onSort(column.id)}
                />
              ) : (
                <TableHead
                  key={column.id}
                  className={cn(column.numeric && "text-end", hidden)}
                >
                  {column.header}
                </TableHead>
              );
            })}
            {rowActions ? <ActionsTableHead /> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const { id, className } = getRowProps?.(row) ?? {};
            return (
              <TableRow
                key={getRowKey(row)}
                id={id}
                className={className}
                data-state={pick?.isTicked(row) ? "selected" : undefined}
              >
                {pick ? (
                  <TableCell className="w-10">{pick.checkbox(row)}</TableCell>
                ) : null}
                {columns.map((column) => (
                  <TableCell
                    key={column.id}
                    className={cn(
                      column.numeric && "text-end tabular-nums",
                      column.wrap && "whitespace-normal break-words",
                      column.hideBelow && HIDE_BELOW[column.hideBelow],
                      column.className,
                    )}
                  >
                    {column.cell(row)}
                  </TableCell>
                ))}
                {rowActions ? (
                  <TableCell className="text-end">
                    <div className="flex items-center justify-end gap-2">
                      {rowActions(row)}
                    </div>
                  </TableCell>
                ) : null}
              </TableRow>
            );
          })}
        </TableBody>
      </DataTableFrame>
      {pagination ? <DataPagination {...pagination} /> : null}
    </div>
  );
}

/**
 * A checkbox with a 44px target: the whole cell around it ticks it. Holding
 * shift while pressing it is passed on, for ticking a range.
 */
function CheckboxTarget({
  children,
  onShift,
}: {
  children: ReactNode;
  onShift: (shift: boolean) => void;
}) {
  return (
    // The label forwards a press anywhere in it to the checkbox inside.
    <label
      className="-m-2 grid size-11 cursor-pointer place-items-center select-none"
      // Before the checkbox reacts, so it knows whether shift was held.
      onClickCapture={(event) => onShift(event.shiftKey)}
    >
      {children}
    </label>
  );
}

/** The checkboxes for one page of rows. */
function rowPicker<TRow>(
  selection: DataTableSelection<TRow>,
  rows: readonly TRow[],
  getRowKey: (row: TRow) => string,
  {
    anchor,
    setAnchor,
  }: { anchor: string | null; setAnchor: (key: string) => void },
) {
  const { selected, onChange, rowLabel, isLocked } = selection;
  const open = rows.filter((row) => !isLocked?.(row)).map(getRowKey);
  const tickedOnPage = open.filter((key) => selected.has(key)).length;
  const allTicked = open.length > 0 && tickedOnPage === open.length;

  let shift = false;
  const keys = rows.map(getRowKey);
  /**
   * Ticks or unticks one row. With shift held, every row between it and the
   * last row pressed on this page follows it, locked rows apart.
   */
  const toggle = (key: string, checked: boolean) => {
    const next = new Set(selected);
    const from = anchor ? keys.indexOf(anchor) : -1;
    const to = keys.indexOf(key);
    const range =
      shift && from >= 0
        ? keys.slice(Math.min(from, to), Math.max(from, to) + 1)
        : [key];
    for (const rangeKey of range) {
      if (!open.includes(rangeKey)) continue;
      if (checked) next.add(rangeKey);
      else next.delete(rangeKey);
    }
    setAnchor(key);
    onChange(next);
  };
  const onShift = (held: boolean) => {
    shift = held;
  };
  const togglePage = (checked: boolean) => {
    const next = new Set(selected);
    for (const key of open) {
      if (checked) next.add(key);
      else next.delete(key);
    }
    onChange(next);
  };

  return {
    isTicked: (row: TRow) =>
      Boolean(isLocked?.(row)) || selected.has(getRowKey(row)),
    pageCheckbox: (
      <CheckboxTarget onShift={onShift}>
        <Checkbox
          aria-label="Select every row on this page"
          checked={allTicked}
          indeterminate={tickedOnPage > 0 && !allTicked}
          disabled={open.length === 0}
          onCheckedChange={(checked) => togglePage(checked === true)}
        />
      </CheckboxTarget>
    ),
    checkbox: (row: TRow) => {
      const locked = Boolean(isLocked?.(row));
      const key = getRowKey(row);
      return (
        <CheckboxTarget onShift={onShift}>
          <Checkbox
            aria-label={rowLabel(row)}
            checked={locked || selected.has(key)}
            disabled={locked}
            onCheckedChange={(checked) => toggle(key, checked === true)}
          />
        </CheckboxTarget>
      );
    },
  };
}
