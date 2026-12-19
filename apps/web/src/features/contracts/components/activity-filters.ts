import {
  CONTRACT_ACTIVITY_ACTIONS,
  type ContractActivityAction,
  type ContractActivityActor,
  type ContractActivityFilters,
  type ContractActivityWorkspace,
} from "@contractflow/contracts-schema";
import { dayBoundsInTimeZone, formatCalendarDate } from "@/lib/format";
import { PAGE_SIZE_OPTIONS } from "@/lib/pagination";
import { CONTRACT_WORKSPACES } from "../contract-workspaces";
import {
  CATEGORY,
  STATUS_CHANGE_ACTION,
  activityCategory,
  activityLabel,
  activityWhere,
  isActivityAction,
  type ActivityCategory,
} from "./activity-labels";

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
    // Views saved before these filters existed have neither.
    const { workspace = "", search = "" } = v;
    const day = (value: unknown) =>
      typeof value === "string" && /^(\d{4}-\d{2}-\d{2})?$/.test(value);
    if (
      !day(v.fromDay) ||
      !day(v.toDay) ||
      typeof v.actorUserId !== "string" ||
      !/^([0-7][0-9A-HJKMNP-TV-Z]{25})?$/i.test(v.actorUserId) ||
      typeof v.action !== "string" ||
      (v.action !== "" && !isActivityAction(v.action)) ||
      (workspace !== "" &&
        !CONTRACT_WORKSPACES.some(({ id }) => id === workspace)) ||
      typeof search !== "string" ||
      search.length > 100 ||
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
        workspace: workspace as ContractActivityWorkspace | "",
        search,
      },
      page: page as number,
      limit: limit as number,
    };
  } catch {
    return null;
  }
}

/** Keeps a `SavedActivityView`, as JSON. */
export function writeActivityView(key: string, view: string) {
  try {
    window.sessionStorage.setItem(key, view);
  } catch {
    // Storage can be unavailable (private mode, quotas); the view still works.
  }
}

/** The filters as the controls hold them. */
export interface ActivityFilterValues {
  fromDay: string;
  toDay: string;
  actorUserId: string;
  action: ContractActivityAction | "";
  workspace: ContractActivityWorkspace | "";
  /** The search the results are for, not what is being typed. */
  search: string;
}

export const NO_ACTIVITY_FILTERS: ActivityFilterValues = {
  fromDay: "",
  toDay: "",
  actorUserId: "",
  action: "",
  workspace: "",
  search: "",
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
      workspace: values.workspace || undefined,
      search: values.search || undefined,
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
  if (values.search) parts.push(`“${values.search}”`);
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
  if (values.workspace) parts.push(activityWhere(values.workspace));
  return parts.length ? `Filtered: ${parts.join(" · ")}` : null;
}
