"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { RiEyeLine } from "@remixicon/react";
import { Button, buttonVariants } from "@workspace/ui/components/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@workspace/ui/components/sheet";
import {
  DataTable,
  type DataTableColumn,
} from "@/components/data-table/data-table";
import { formatDateTime, formatExactDateTime } from "@/lib/format";
import type { ContractActivityItem } from "@/services/contractApi";
import {
  activityActor,
  activityAffected,
  activityLabel,
  activityReasonLabel,
  activityWhere,
} from "./activity-labels";
import { WorkspaceIcon } from "./workspace-icon";

/** The log's columns, in reading order. */
export const ACTIVITY_COLUMN_HEADERS = [
  "When",
  "What happened",
  "Performed by",
  "What was affected",
] as const;

export interface ActivityViewer {
  membershipId: string;
  companyName: string;
}

/** Where an entry's record is, such as "Open Sites". */
export interface ActivityLink {
  href: string;
  text: string;
}

interface ActivityContext {
  /** The signed-in member, to show their own entries as "You". */
  viewer?: ActivityViewer;
  timeZone?: string;
}

/** A workspace with its icon, or the whole contract. */
function ActivityWhere({ workspace }: Pick<ContractActivityItem, "workspace">) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {workspace ? (
        <WorkspaceIcon workspace={workspace} className="size-3.5" />
      ) : null}
      {activityWhere(workspace)}
    </span>
  );
}

function ActivityWhen({
  entry,
  timeZone,
}: { entry: ContractActivityItem } & Pick<ActivityContext, "timeZone">) {
  return (
    <time
      dateTime={entry.occurredAt}
      className="font-normal text-muted-foreground tabular-nums"
    >
      {formatDateTime(entry.occurredAt, { timeZone })}
    </time>
  );
}

/** The action and the API's sentence, two lines of it: View shows it all. */
function ActivityWhat({ entry }: { entry: ContractActivityItem }) {
  return (
    <div className="min-w-0">
      <p className="font-medium break-words">{activityLabel(entry.action)}</p>
      {entry.summary ? (
        <p className="line-clamp-2 text-xs leading-5 break-words text-muted-foreground">
          {entry.summary}
        </p>
      ) : null}
    </div>
  );
}

function activityColumns({
  viewer,
  timeZone,
}: ActivityContext): DataTableColumn<ContractActivityItem>[] {
  const [when, what, who, affected] = ACTIVITY_COLUMN_HEADERS;
  return [
    {
      id: "when",
      header: when,
      cell: (entry) => <ActivityWhen entry={entry} timeZone={timeZone} />,
    },
    {
      id: "what",
      header: what,
      cell: (entry) => <ActivityWhat entry={entry} />,
      wrap: true,
      className: "min-w-48",
    },
    {
      id: "who",
      header: who,
      cell: (entry) => (
        <span className="font-medium">{activityActor(entry, viewer)}</span>
      ),
      wrap: true,
      className: "min-w-32",
    },
    {
      id: "affected",
      header: affected,
      cell: (entry) => (
        <>
          <p className="font-medium">{activityAffected(entry.action)}</p>
          <p className="text-xs leading-5 text-muted-foreground">
            <ActivityWhere workspace={entry.workspace} />
          </p>
        </>
      ),
    },
  ];
}

/**
 * Activity entries as a striped table (cards on phones), each with a View
 * button that opens everything about it in a side panel.
 */
export function ActivityTable({
  label,
  entries,
  viewer,
  timeZone,
  link,
}: {
  /** The table's accessible name. */
  label: string;
  entries: readonly ContractActivityItem[];
  /** Where an entry's record is, or null. */
  link: (entry: ContractActivityItem) => ActivityLink | null;
} & ActivityContext) {
  // The entry stays while the panel closes, so it doesn't empty on its way out.
  const [viewed, setViewed] = useState<ContractActivityItem | null>(null);
  const [open, setOpen] = useState(false);

  const viewButton = (entry: ContractActivityItem) => (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      aria-label={`View: ${activityLabel(entry.action)}, ${formatDateTime(entry.occurredAt, { timeZone })}`}
      aria-haspopup="dialog"
      onClick={() => {
        setViewed(entry);
        setOpen(true);
      }}
    >
      <RiEyeLine aria-hidden="true" data-icon="inline-start" />
      View
    </Button>
  );

  return (
    <>
      <DataTable
        label={label}
        columns={activityColumns({ viewer, timeZone })}
        rows={entries}
        getRowKey={(entry) => entry.id}
        getRowProps={() => ({ className: "even:bg-muted/40" })}
        rowActions={viewButton}
        renderCard={(entry) => (
          <>
            <p className="text-xs text-muted-foreground">
              <ActivityWhen entry={entry} timeZone={timeZone} />
            </p>
            <ActivityWhat entry={entry} />
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Performed by</dt>
              <dd className="break-words">{activityActor(entry, viewer)}</dd>
              <dt className="text-muted-foreground">Affected</dt>
              <dd>{activityAffected(entry.action)}</dd>
              <dt className="text-muted-foreground">Workspace</dt>
              <dd>
                <ActivityWhere workspace={entry.workspace} />
              </dd>
            </dl>
            <div className="-ms-3">{viewButton(entry)}</div>
          </>
        )}
        loadingLabel="Loading activity…"
        empty={null}
      />
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="overflow-y-auto">
          {viewed ? (
            <ActivityDetails
              entry={viewed}
              viewer={viewer}
              timeZone={timeZone}
              link={link(viewed)}
            />
          ) : null}
        </SheetContent>
      </Sheet>
    </>
  );
}

/** One entry in full. */
function ActivityDetails({
  entry,
  viewer,
  timeZone,
  link,
}: {
  entry: ContractActivityItem;
  link: ActivityLink | null;
} & ActivityContext) {
  return (
    <>
      <SheetHeader className="pe-14">
        <SheetTitle>{activityLabel(entry.action)}</SheetTitle>
        <SheetDescription className="break-words">
          {entry.summary || "No description was recorded."}
        </SheetDescription>
      </SheetHeader>
      <dl className="space-y-4 px-6 pb-6">
        <Detail label="When">
          <time dateTime={entry.occurredAt}>
            {formatExactDateTime(entry.occurredAt, { timeZone })}
          </time>
        </Detail>
        <Detail label="Performed by">{activityActor(entry, viewer)}</Detail>
        <Detail label="What was affected">
          {activityAffected(entry.action)}
        </Detail>
        <Detail label="Workspace">
          <ActivityWhere workspace={entry.workspace} />
        </Detail>
        {entry.reason ? (
          <Detail label={activityReasonLabel(entry.action)}>
            <span className="whitespace-pre-line">{entry.reason}</span>
          </Detail>
        ) : null}
      </dl>
      {link ? (
        <SheetFooter>
          <Link href={link.href} className={buttonVariants()}>
            {link.text}
          </Link>
        </SheetFooter>
      ) : null}
    </>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-sm font-medium break-words">{children}</dd>
    </div>
  );
}
