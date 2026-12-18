"use client";

import Link from "next/link";
import {
  RiAlarmWarningLine,
  RiBankCardLine,
  RiBillLine,
  RiCalendarCheckLine,
  RiExchangeFundsLine,
  RiArrowRightLine,
  RiBuilding2Line,
  RiFileList3Line,
  RiFileTextLine,
  RiFlagLine,
  RiHistoryLine,
  RiMapPinLine,
  RiQuillPenLine,
  RiUserSettingsLine,
  type RemixiconComponentType,
} from "@remixicon/react";
import { Alert, AlertDescription } from "@workspace/ui/components/alert";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
  DataTable,
  DataTableSkeleton,
  type DataTableColumn,
} from "@/components/data-table/data-table";
import { DataTableFilters } from "@/components/data-table/data-table-filters";
import { DataTableToolbar } from "@/components/data-table/data-table-toolbar";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@workspace/ui/components/empty";
import { useEffect, useState, type ReactNode } from "react";
import {
  CONTRACT_ACTIVITY_ACTIONS,
  type ContractActivityAction,
  type ContractActivityActor,
  type ContractActivityFilters,
} from "@contractflow/contracts-schema";
import { DataPagination } from "@/components/pagination/data-pagination";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useKeepPageInRange, usePagination } from "@/hooks/use-pagination";
import { PAGE_SIZE_OPTIONS } from "@/lib/pagination";
import { useUserTimeZone } from "@/hooks/use-user-time-zone";
import { getApiErrorMessage, getApiErrorStatus } from "@/lib/apiError";
import {
  dayBoundsInTimeZone,
  formatCalendarDate,
  formatDateTime,
  humanizeEnumValue,
} from "@/lib/format";
import {
  useGetContractActivityActorsQuery,
  useGetContractActivityQuery,
  type ContractActivityItem,
} from "@/services/contractApi";
import {
  CONTRACT_SECTIONS,
  contractSectionHref,
  isRestrictedContractSection,
  type ContractSection,
  type RestrictedContractSection,
} from "../contract-sections";
import { CONTRACT_WORKSPACES } from "../contract-workspaces";
import { WorkspaceIcon } from "./workspace-icon";

/**
 * Status changes are written to both the status history and the activity
 * log. The status history is the complete record (it covers every party), so
 * the timeline leaves these entries out instead of listing them twice.
 */
export const STATUS_CHANGE_ACTION = "contract.status_transitioned";

type ActivityCategory =
  | "contract"
  | "project"
  | "variations"
  | "siteLogs"
  | "invoices"
  | "payments"
  | "hse"
  | "documents"
  | "roles"
  | "parties"
  | "sites"
  | "signatories";

const CATEGORY: Record<
  ActivityCategory,
  { label: string; icon: RemixiconComponentType }
> = {
  contract: { label: "Contract", icon: RiFileList3Line },
  project: { label: "Stages and milestones", icon: RiFlagLine },
  variations: { label: "Variations", icon: RiExchangeFundsLine },
  siteLogs: { label: "Daily site logs", icon: RiCalendarCheckLine },
  invoices: { label: "Invoices", icon: RiBillLine },
  payments: { label: "Payments", icon: RiBankCardLine },
  hse: { label: "Incidents and inspections", icon: RiAlarmWarningLine },
  documents: { label: "Documents", icon: RiFileTextLine },
  roles: { label: "Roles", icon: RiUserSettingsLine },
  parties: { label: "Parties", icon: RiBuilding2Line },
  sites: { label: "Sites", icon: RiMapPinLine },
  signatories: { label: "Signatories", icon: RiQuillPenLine },
};

/** Readable names for the actions the API currently records. */
const ACTION_LABEL: Record<string, string> = {
  "contract.created": "Contract created",
  "contract.updated": "Contract details updated",
  "contract.workspaces_added": "Workspaces added",
  "contract.workspaces_removed": "Workspaces removed",
  "contract.deleted": "Contract archived",
  "contract.restored": "Contract restored",
  "contract.subcontract_created": "Subcontract created",
  "contract.site_created": "Site added",
  "contract.site_updated": "Site updated",
  "contract.signatory_recorded": "Signatory recorded",
  "contract.party_invitation_created": "Company invited",
  "contract.party_invitation_revoked": "Company invitation revoked",
  "contract.party_invitation_accepted": "Contract invitation accepted",
  "contract.party_invitation_rejected": "Contract invitation declined",
  "contract.role_assigned": "Contract role assigned",
  "contract.role_revoked": "Contract role revoked",
  "contract.role_invitation_created": "Role invitation sent",
  "contract.role_invitation_revoked": "Role invitation revoked",
  "contract.workspace_admin_granted": "Workspace Admin rights granted",
  "contract.workspace_admin_revoked": "Workspace Admin rights revoked",
  "document.upload_initiated": "Document upload started",
  "document.upload_completed": "Document uploaded",
  "document.upload_failed": "Document upload failed",
  "document.version_added": "New document version",
  "document.downloaded": "Document downloaded",
  "document.deleted": "Document deleted",
  "stage.created": "Stage created",
  "stage.updated": "Stage plan changed",
  "stage.status_changed": "Stage status changed",
  "stage.applicability_changed": "Stage applicability changed",
  "stage.completed": "Stage completed",
  "milestone.created": "Milestone created",
  "milestone.updated": "Milestone plan changed",
  "milestone.started": "Milestone work started",
  "milestone.submitted": "Milestone submitted for review",
  "milestone.resubmitted": "Milestone resubmitted for review",
  "milestone.evidence_attached": "Completion evidence attached",
  "milestone.approved": "Milestone approved",
  "milestone.partially_approved": "Milestone partially approved",
  "milestone.rejected": "Milestone rejected",
  "milestone.outstanding_items_updated": "Outstanding work accepted",
  "milestone.completed": "Milestone completed",
  "variation.created": "Variation drafted",
  "variation.updated": "Variation changed",
  "variation.submitted": "Variation submitted",
  "variation.review_started": "Variation review started",
  "variation.information_requested":
    "More information requested on a variation",
  "variation.resubmitted": "Variation resubmitted",
  "variation.second_approval_requested": "Variation sent for second approval",
  "variation.approved": "Variation approved",
  "variation.rejected": "Variation rejected",
  "variation.withdrawn": "Variation withdrawn",
  "contract.value_adjusted": "Contract value changed by a variation",
  "contract.end_date_revised": "Revised end date changed by a variation",
  "site_log.created": "Daily log started",
  "site_log.updated": "Daily log changed",
  "site_log.submitted": "Daily log submitted",
  "site_log.draft_discarded": "Draft daily log discarded",
  "site_log.correction_started": "Daily log correction started",
  "site_log.corrected": "Corrected daily log submitted",
  "invoice.created": "Invoice drafted",
  "invoice.updated": "Draft invoice changed",
  "invoice.submitted": "Invoice submitted",
  "invoice.certified": "Invoice certified",
  "invoice.rejected": "Invoice rejected",
  "invoice.draft_discarded": "Draft invoice discarded",
  "payment.recorded": "Payment recorded",
  "payment.approved": "Payment approved",
  "payment.rejected": "Payment rejected",
  "payment.cancelled": "Payment cancelled",
  "payment.receipt_confirmed": "Payment receipt confirmed",
  "incident.reported": "Incident reported",
  "incident.investigation_started": "Incident investigation started",
  "incident.updated": "Incident investigation updated",
  "incident.people_updated": "People involved updated",
  "incident.submitted_for_closure": "Incident submitted for closure",
  "incident.returned": "Incident returned to the investigation",
  "incident.closed": "Incident closed",
  "corrective_action.raised": "Corrective action raised",
  "corrective_action.completed": "Corrective action completed",
  "corrective_action.verified": "Corrective action verified",
  "corrective_action.returned": "Corrective action sent back",
  "corrective_action.cancelled": "Corrective action cancelled",
  "inspection.scheduled": "Inspection scheduled",
  "inspection.updated": "Inspection updated",
  "inspection.started": "Inspection started",
  "inspection.finding_recorded": "Inspection finding recorded",
  "inspection.finding_updated": "Inspection finding updated",
  "inspection.finding_removed": "Inspection finding removed",
  "inspection.completed": "Inspection completed",
  "inspection.cancelled": "Inspection cancelled",
};

/** The category an action belongs to, from its name. */
export function activityCategory(action: string): ActivityCategory {
  if (action.startsWith("document.")) return "documents";
  if (action.startsWith("site_log.")) return "siteLogs";
  if (action.startsWith("invoice.")) return "invoices";
  if (action.startsWith("payment.")) return "payments";
  if (
    action.startsWith("incident.") ||
    action.startsWith("inspection.") ||
    action.startsWith("corrective_action.")
  )
    return "hse";
  if (
    action.startsWith("variation.") ||
    action === "contract.value_adjusted" ||
    action === "contract.end_date_revised"
  ) {
    return "variations";
  }
  if (action.startsWith("stage.") || action.startsWith("milestone.")) {
    return "project";
  }
  if (/role|workspace_admin/.test(action)) return "roles";
  if (action.includes("party_invitation")) return "parties";
  if (action.includes("site_")) return "sites";
  if (action.includes("signatory")) return "signatories";
  return "contract";
}

/**
 * The label for an action. An action added to the API later still reads as
 * words (`contract.milestone_added` becomes "Milestone added"), never as the
 * raw identifier.
 */
export function activityLabel(action: string): string {
  return (
    ACTION_LABEL[action] ??
    humanizeEnumValue(action.slice(action.indexOf(".") + 1))
  );
}

/**
 * Who acted: "You" for the viewer's own membership, otherwise the name the
 * API resolved within the viewer's company. Without one (the API returns
 * null), it falls back to the company rather than inventing a name.
 */
export function activityActor(
  entry: Pick<ContractActivityItem, "actorUserId" | "actorName">,
  viewer?: { membershipId: string; companyName: string },
): string {
  if (viewer && entry.actorUserId === viewer.membershipId) return "You";
  const name = entry.actorName?.trim();
  if (name) return name;
  return viewer?.companyName
    ? `A member of ${viewer.companyName}`
    : "A member of your company";
}

/**
 * Where each action's records are listed in this contract. The link always
 * stays in the contract that is open: it is built from the action and the
 * current contract, never from an entry's `entityId` (a generated id, not the
 * record's). Each section loads its records through its own guarded API.
 *
 * Left out on purpose: contract-level actions (created, details updated,
 * archived, restored, workspaces removed, status changed, subcontract
 * created), whose record is the
 * contract already open, and
 * `document.deleted`, whose document no longer exists.
 */
const ACTION_SECTION: Partial<Record<ContractActivityAction, ContractSection>> =
  {
    "contract.site_created": "sites",
    "contract.site_updated": "sites",
    "contract.signatory_recorded": "signatories",
    "contract.party_invitation_created": "parties",
    "contract.party_invitation_revoked": "parties",
    "contract.party_invitation_accepted": "parties",
    "contract.party_invitation_rejected": "parties",
    "contract.role_assigned": "roles",
    "contract.role_revoked": "roles",
    "contract.role_invitation_created": "roles",
    "contract.role_invitation_revoked": "roles",
    "contract.workspace_admin_granted": "roles",
    "contract.workspace_admin_revoked": "roles",
    "document.upload_initiated": "documents",
    "document.upload_completed": "documents",
    "document.upload_failed": "documents",
    "document.version_added": "documents",
    "document.downloaded": "documents",
  };

/** Whether the viewer can use each restricted section; undefined = unknown. */
export type ActivitySectionAccess = Partial<
  Record<RestrictedContractSection, boolean | undefined>
>;

/**
 * The section an entry links to, or null. A restricted section (roles, sites,
 * signatories) is offered only when the viewer can use it, like its tab; the
 * API decides access either way.
 */
export function activityDestination(
  action: string,
  access: ActivitySectionAccess = {},
): ContractSection | null {
  const section = isActivityAction(action) ? ACTION_SECTION[action] : undefined;
  if (!section) return null;
  if (isRestrictedContractSection(section) && access[section] !== true) {
    return null;
  }
  return section;
}

function sectionLabel(section: ContractSection): string {
  return CONTRACT_SECTIONS.find(({ id }) => id === section)?.label ?? section;
}

/** The timeline's filters and page, kept while the user visits other tabs. */
export interface SavedActivityView {
  values: ActivityFilterValues;
  page: number;
  limit: number;
}

const ACTIVITY_VIEW_KEY = "contractflow:contract-activity";

export function activityViewKey(companyId: string, contractId: string) {
  return `${ACTIVITY_VIEW_KEY}:${companyId}:${contractId}`;
}

/**
 * The view saved for this company and contract in this browser tab, or null.
 * It is a convenience only: anything malformed is ignored, and every value
 * goes through the same API validation and authorization as a fresh choice.
 */
export function readActivityView(key: string): SavedActivityView | null {
  let raw: string | null = null;
  try {
    raw = window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const saved: unknown = JSON.parse(raw);
    if (!saved || typeof saved !== "object") return null;
    const { values, page, limit } = saved as Record<string, unknown>;
    const v = (values ?? {}) as Record<string, unknown>;
    const day = (value: unknown) =>
      typeof value === "string" && /^(\d{4}-\d{2}-\d{2})?$/.test(value);
    if (
      !day(v.fromDay) ||
      !day(v.toDay) ||
      typeof v.actorUserId !== "string" ||
      !/^([0-7][0-9A-HJKMNP-TV-Z]{25})?$/i.test(v.actorUserId) ||
      typeof v.action !== "string" ||
      (v.action !== "" && !isActivityAction(v.action)) ||
      !Number.isInteger(page) ||
      (page as number) < 1 ||
      !PAGE_SIZE_OPTIONS.includes(limit as number)
    ) {
      return null;
    }
    return {
      values: {
        fromDay: v.fromDay as string,
        toDay: v.toDay as string,
        actorUserId: v.actorUserId,
        action: v.action as ContractActivityAction | "",
      },
      page: page as number,
      limit: limit as number,
    };
  } catch {
    return null;
  }
}

function writeActivityView(key: string, view: SavedActivityView) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(view));
  } catch {
    // Storage can be unavailable (private mode, quotas); the view still works.
  }
}

/** What the filter controls hold: calendar days, a membership id, an action. */
export interface ActivityFilterValues {
  fromDay: string;
  toDay: string;
  actorUserId: string;
  action: ContractActivityAction | "";
}

export const NO_ACTIVITY_FILTERS: ActivityFilterValues = {
  fromDay: "",
  toDay: "",
  actorUserId: "",
  action: "",
};

/**
 * The API filters for the controls' values. Days become the first and last
 * instant of that day in the viewer's time zone. An end day before the start
 * day is reported instead of sent, so the API never sees a range it refuses.
 */
export function toActivityQueryFilters(
  values: ActivityFilterValues,
  timeZone: string | undefined,
): { filters: ContractActivityFilters; rangeError: string | null } {
  const from = values.fromDay
    ? dayBoundsInTimeZone(values.fromDay, timeZone)
    : null;
  const to = values.toDay ? dayBoundsInTimeZone(values.toDay, timeZone) : null;
  const rangeError =
    from && to && from.start > to.end
      ? "The end date is before the start date."
      : null;
  return {
    filters: {
      fromDate: rangeError ? undefined : from?.start,
      toDate: rangeError ? undefined : to?.end,
      actorUserId: values.actorUserId || undefined,
      action: values.action || undefined,
    },
    rangeError,
  };
}

/** The action filter's choices, grouped by category. Status changes are left
 *  to the status history, as in the timeline itself. */
export const ACTION_FILTER_GROUPS = (
  Object.keys(CATEGORY) as ActivityCategory[]
)
  .map((category) => ({
    category,
    label: CATEGORY[category].label,
    actions: CONTRACT_ACTIVITY_ACTIONS.filter(
      (action) =>
        action !== STATUS_CHANGE_ACTION &&
        activityCategory(action) === category,
    ),
  }))
  .filter((group) => group.actions.length > 0);

function isActivityAction(value: string): value is ContractActivityAction {
  return (CONTRACT_ACTIVITY_ACTIONS as readonly string[]).includes(value);
}

/** The actor filter's option text: the name, "(you)" for the viewer. */
export function actorOptionLabel(
  actor: ContractActivityActor,
  viewerMembershipId?: string,
): string {
  const name = actor.actorName?.trim() || "Unnamed member";
  return actor.actorUserId === viewerMembershipId ? `${name} (you)` : name;
}

/** A sentence naming the active filters, for sighted and screen-reader users. */
export function describeActivityFilters(
  values: ActivityFilterValues,
  actors: readonly ContractActivityActor[],
  viewerMembershipId?: string,
): string | null {
  const parts: string[] = [];
  if (values.fromDay && values.toDay) {
    parts.push(
      `${formatCalendarDate(values.fromDay)} to ${formatCalendarDate(values.toDay)}`,
    );
  } else if (values.fromDay) {
    parts.push(`from ${formatCalendarDate(values.fromDay)}`);
  } else if (values.toDay) {
    parts.push(`up to ${formatCalendarDate(values.toDay)}`);
  }
  if (values.actorUserId) {
    const actor = actors.find(
      (candidate) => candidate.actorUserId === values.actorUserId,
    );
    parts.push(
      actor ? actorOptionLabel(actor, viewerMembershipId) : "one member",
    );
  }
  if (values.action) parts.push(activityLabel(values.action));
  return parts.length ? `Filtered: ${parts.join(" · ")}` : null;
}

/**
 * The contract's activity timeline: what members of the viewer's company did
 * on it, newest first. Shown beside the status history, which stays the
 * record of status changes. The API requires an active contract role and
 * scopes the entries to the caller's company; this component only presents
 * what it returns.
 */
export function ContractActivity({
  companyId,
  contractId,
  viewer,
  sectionAccess,
}: {
  companyId: string;
  contractId: string;
  /** The signed-in member, to show their own entries as "You". */
  viewer?: { membershipId: string; companyName: string };
  /** Which restricted sections the viewer can open, as for their tabs. */
  sectionAccess?: ActivitySectionAccess;
}) {
  const timeZone = useUserTimeZone();
  // Restores this contract's filters and page after visiting another tab.
  const viewKey = activityViewKey(companyId, contractId);
  const [saved] = useState(() => readActivityView(viewKey));
  const pagination = usePagination(saved?.limit ?? 10, saved?.page);
  const [values, setValues] = useState<ActivityFilterValues>(
    saved?.values ?? NO_ACTIVITY_FILTERS,
  );
  useEffect(() => {
    writeActivityView(viewKey, {
      values,
      page: pagination.page,
      limit: pagination.limit,
    });
  }, [viewKey, values, pagination.page, pagination.limit]);
  // Dates apply once they stop changing, so typing a year doesn't send a
  // request per keystroke; selects apply at once.
  // Both dates share one pause, so setting a range sends one request.
  // Clearing a date applies at once, so "Clear filters" never sends an old one.
  const [debouncedFromDay, debouncedToDay] = useDebouncedValue(
    `${values.fromDay}|${values.toDay}`,
    400,
  ).split("|");
  const fromDay = values.fromDay ? debouncedFromDay : "";
  const toDay = values.toDay ? debouncedToDay : "";
  const { filters, rangeError } = toActivityQueryFilters(
    { ...values, fromDay, toDay },
    timeZone,
  );
  const activity = useGetContractActivityQuery(
    {
      companyId,
      contractId,
      page: pagination.page,
      limit: pagination.limit,
      ...filters,
    },
    // An audit trail should be current whenever it is opened.
    { refetchOnMountOrArgChange: true },
  );
  // currentData belongs to exactly these arguments, so a slower response for
  // earlier filters never replaces the results of newer ones.
  const data = activity.currentData;
  useKeepPageInRange(data?.meta, pagination.setPage);

  const loading = activity.isLoading || (activity.isFetching && !data);
  const noAccess = getApiErrorStatus(activity.error) === 403;
  // The member list is fetched once the activity has loaded, never for
  // someone the API refuses. `data` keeps the last result while new filters
  // load, so the list stays put between filter changes.
  const actors =
    useGetContractActivityActorsQuery(
      { companyId, contractId },
      { skip: !activity.data },
    ).currentData ?? [];

  const update = (patch: Partial<ActivityFilterValues>) => {
    setValues((current) => ({ ...current, ...patch }));
    pagination.resetPage();
  };
  const clearFilters = () => {
    setValues(NO_ACTIVITY_FILTERS);
    pagination.resetPage();
  };
  const filtered = Object.values(values).some(Boolean);
  const summary = describeActivityFilters(values, actors, viewer?.membershipId);
  const entries = (data?.data ?? []).filter(
    (entry) => entry.action !== STATUS_CHANGE_ACTION,
  );
  const hiddenStatusChanges = (data?.data.length ?? 0) - entries.length;
  const companyLabel = viewer?.companyName ?? "your company";
  const table: ActivityTableContext = {
    viewer,
    timeZone,
    what: (entry) => {
      const label = activityLabel(entry.action);
      const destination = activityDestination(entry.action, sectionAccess);
      return (
        <ActivityWhat
          entry={entry}
          link={
            destination
              ? {
                  href: contractSectionHref(
                    contractId,
                    destination,
                    entry.target,
                  ),
                  text: `Open ${sectionLabel(destination)}`,
                  // The name starts with the visible text, then says which entry.
                  name: `Open ${sectionLabel(destination)}: ${label}`,
                }
              : null
          }
        />
      );
    },
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Activity</h2>
        </CardTitle>
        <CardDescription>
          What members of {companyLabel} have done on this contract, newest
          first. Other companies&apos; actions aren&apos;t shown here.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {noAccess ? null : (
          <div className="space-y-3">
            <DataTableToolbar>
              <DataTableFilters
                label="activity"
                fields={[
                  {
                    kind: "dateRange",
                    id: "when",
                    group: "When",
                    label: "Date",
                    from: values.fromDay,
                    to: values.toDay,
                  },
                  {
                    kind: "select",
                    id: "actor",
                    group: "Who and what",
                    label: "Member",
                    value: values.actorUserId,
                    options: [
                      { value: "", label: "All members" },
                      ...actors.map((actor) => ({
                        value: actor.actorUserId,
                        label: actorOptionLabel(actor, viewer?.membershipId),
                      })),
                    ],
                  },
                  {
                    kind: "select",
                    id: "action",
                    group: "Who and what",
                    label: "Action",
                    value: values.action,
                    options: [
                      { value: "", label: "All actions" },
                      ...ACTION_FILTER_GROUPS.flatMap((group) =>
                        group.actions.map((action) => ({
                          value: action,
                          label: activityLabel(action),
                          group: group.label,
                        })),
                      ),
                    ],
                  },
                ]}
                onApply={(next) =>
                  update({
                    fromDay: next["when.from"],
                    toDay: next["when.to"],
                    actorUserId: next.actor,
                    action: isActivityAction(next.action) ? next.action : "",
                  })
                }
              />
            </DataTableToolbar>
            {rangeError ? (
              <p
                role="alert"
                className="text-sm text-destructive-soft-foreground"
              >
                {rangeError}
              </p>
            ) : null}
            {filtered ? (
              <p aria-live="polite" className="sr-only">
                {summary}
              </p>
            ) : null}
          </div>
        )}
        {activity.error && !data ? (
          noAccess ? (
            <div className="space-y-1 py-2">
              <p className="text-sm font-medium">
                Activity is shared with the contract team
              </p>
              <p className="text-sm text-muted-foreground">
                Only people who hold a role on this contract can see its
                activity. A Company Administrator can assign contract roles from
                the Roles section. The status history above stays available.
              </p>
            </div>
          ) : (
            <Alert variant="destructive">
              <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
                <span>
                  {getApiErrorMessage(
                    activity.error,
                    "Unable to load contract activity.",
                  )}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void activity.refetch()}
                >
                  Retry
                </Button>
              </AlertDescription>
            </Alert>
          )
        ) : loading ? (
          <DataTableSkeleton
            label="Loading contract activity"
            columns={ACTIVITY_COLUMN_HEADERS}
            rows={3}
          />
        ) : data && data.meta.totalItems > 0 ? (
          <div className="space-y-5">
            {entries.length ? (
              <DataTable
                label="Contract activity"
                columns={activityTableColumns(table)}
                rows={entries}
                getRowKey={(entry) => entry.id}
                renderCard={(entry) => (
                  <ActivityTableCard entry={entry} {...table} />
                )}
                loadingLabel="Loading contract activity"
                empty={null}
              />
            ) : null}
            {hiddenStatusChanges > 0 ? (
              <p className="text-xs text-muted-foreground">
                {hiddenStatusChanges === 1
                  ? "1 status change on this page is"
                  : `${hiddenStatusChanges} status changes on this page are`}{" "}
                listed in the status history above.
              </p>
            ) : null}
            <DataPagination
              meta={data.meta}
              itemLabel="activity records"
              isFetching={activity.isFetching}
              onPageChange={pagination.setPage}
              onPageSizeChange={pagination.setLimit}
            />
          </div>
        ) : filtered ? (
          <Empty className="p-6">
            <EmptyHeader>
              <EmptyMedia variant="icon" className="rounded-full">
                <RiHistoryLine aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle className="text-sm">
                No activity matches these filters
              </EmptyTitle>
              <EmptyDescription className="text-xs">
                Try a wider date range, another member or another action.
              </EmptyDescription>
            </EmptyHeader>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={clearFilters}
            >
              Clear filters
            </Button>
          </Empty>
        ) : (
          <Empty className="p-6">
            <EmptyHeader>
              <EmptyMedia variant="icon" className="rounded-full">
                <RiHistoryLine aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle className="text-sm">No activity yet</EmptyTitle>
              <EmptyDescription className="text-xs">
                Changes your company makes to this contract, such as roles,
                sites, invitations and documents, will appear here.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </CardContent>
    </Card>
  );
}

/** The workspace an entry changed, or the whole contract. */
export function activityWhere(
  workspace: ContractActivityItem["workspace"],
): string {
  if (!workspace) return "Whole contract";
  return (
    CONTRACT_WORKSPACES.find(({ id }) => id === workspace)?.label ??
    humanizeEnumValue(workspace)
  );
}

/** Where an entry happened: the workspace with its icon, or the contract. */
function ActivityWhere({
  workspace,
}: {
  workspace: ContractActivityItem["workspace"];
}) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {workspace ? (
        <WorkspaceIcon
          workspace={workspace}
          className="size-3.5 text-muted-foreground"
        />
      ) : null}
      {activityWhere(workspace)}
    </span>
  );
}

/** The log's columns, in reading order: when, what happened, who, where, kind. */
export const ACTIVITY_COLUMN_HEADERS = [
  "When",
  "What happened",
  "Who",
  "Where",
  "Kind",
] as const;

/** What every activity table needs to show an entry. */
export interface ActivityTableContext {
  viewer: { membershipId: string; companyName: string } | undefined;
  timeZone: string | undefined;
  /** The "What happened" cell: each page adds its own links and notes. */
  what: (entry: ContractActivityItem) => ReactNode;
}

function ActivityWhen({
  entry,
  timeZone,
}: {
  entry: ContractActivityItem;
  timeZone: string | undefined;
}) {
  return (
    <time dateTime={entry.occurredAt}>
      {formatDateTime(entry.occurredAt, { timeZone })}
    </time>
  );
}

/**
 * The action, the API's sentence about it, anything the page adds (such as a
 * reason), and a link to the entry's record.
 */
export function ActivityWhat({
  entry,
  link,
  children,
}: {
  entry: ContractActivityItem;
  /** Where the record is; `name` is the link's accessible name. */
  link?: { href: string; text: string; name: string } | null;
  children?: ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-1">
      <p className="font-medium break-words">{activityLabel(entry.action)}</p>
      {entry.summary ? (
        <p className="break-words text-muted-foreground">{entry.summary}</p>
      ) : null}
      {children}
      {link ? (
        <Link
          href={link.href}
          aria-label={link.name}
          className="inline-flex items-center gap-1 rounded-sm text-primary underline-offset-4 hover:underline"
        >
          {link.text}
          <RiArrowRightLine className="size-3.5" aria-hidden="true" />
        </Link>
      ) : null}
    </div>
  );
}

function ActivityKind({ action }: { action: string }) {
  const category = CATEGORY[activityCategory(action)];
  const Icon = category.icon;
  return (
    <Badge variant="outline" className="gap-1 font-normal">
      <Icon aria-hidden="true" className="size-3.5" />
      {category.label}
    </Badge>
  );
}

/** The activity table's columns: when, what happened, who, where, kind. */
export function activityTableColumns(
  context: ActivityTableContext,
): DataTableColumn<ContractActivityItem>[] {
  const [when, what, who, where, kind] = ACTIVITY_COLUMN_HEADERS;
  return [
    {
      id: "when",
      header: when,
      cell: (entry) => (
        <ActivityWhen entry={entry} timeZone={context.timeZone} />
      ),
      className: "align-top",
    },
    {
      id: "what",
      header: what,
      cell: context.what,
      wrap: true,
      className: "min-w-64 align-top",
    },
    {
      id: "who",
      header: who,
      cell: (entry) => <span>{activityActor(entry, context.viewer)}</span>,
      wrap: true,
      className: "align-top",
    },
    {
      id: "where",
      header: where,
      cell: (entry) => <ActivityWhere workspace={entry.workspace} />,
      className: "align-top",
    },
    {
      id: "kind",
      header: kind,
      cell: (entry) => <ActivityKind action={entry.action} />,
      className: "align-top",
    },
  ];
}

/** An entry on phones: the same fields, in the same order, as the table. */
export function ActivityTableCard({
  entry,
  viewer,
  timeZone,
  what,
}: { entry: ContractActivityItem } & ActivityTableContext) {
  return (
    <>
      <p className="text-xs text-muted-foreground">
        <ActivityWhen entry={entry} timeZone={timeZone} />
      </p>
      <div className="text-sm">{what(entry)}</div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Who</dt>
        <dd className="break-words">{activityActor(entry, viewer)}</dd>
        <dt className="text-muted-foreground">Where</dt>
        <dd>
          <ActivityWhere workspace={entry.workspace} />
        </dd>
        <dt className="text-muted-foreground">Kind</dt>
        <dd>
          <ActivityKind action={entry.action} />
        </dd>
      </dl>
    </>
  );
}
