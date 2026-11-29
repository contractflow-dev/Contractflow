import { ESiteDailyLogStatus } from "@contractflow/contracts-schema";
import type { StatusTone } from "@/components/status-badge/status-badge";
import { contractWorkspaceHref } from "../contract-workspaces";
import { addCalendarDays } from "./variation-dates";

export const DAILY_LOG_STATUS: Record<
  ESiteDailyLogStatus,
  { label: string; tone: StatusTone }
> = {
  [ESiteDailyLogStatus.DRAFT]: { label: "Draft", tone: "neutral" },
  [ESiteDailyLogStatus.SUBMITTED]: { label: "Submitted", tone: "success" },
  [ESiteDailyLogStatus.SUPERSEDED]: { label: "Corrected", tone: "inactive" },
};

export function dailyLogsHref(contractId: string): string {
  return contractWorkspaceHref(contractId, "project", "daily-logs");
}

export function dailyLogHref(contractId: string, logId: string): string {
  return `${dailyLogsHref(contractId)}/${logId}`;
}

/** Minutes as words: "7 h 30 min", "45 min", "None". */
export function formatMinutes(minutes: number): string {
  if (!minutes) return "None";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} min`;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/**
 * Hours as typed ("7.5", "8", "0.25") to whole minutes; empty is zero.
 * Null for anything else, or more than 24 hours.
 */
export function hoursToMinutes(text: string): number | null {
  const value = text.trim();
  if (!value) return 0;
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(value)) return null;
  const minutes = Math.round(Number(value) * 60);
  return minutes <= 1440 ? minutes : null;
}

/** Minutes as an hours field shows them: 450 → "7.5". */
export function minutesToHours(minutes: number): string {
  if (!minutes) return "";
  return String(Math.round((minutes / 60) * 100) / 100);
}

/** The calendar's window: `days` days ending on `lastDay`. */
export function calendarWindow(lastDay: string, days = 14) {
  return { fromDay: addCalendarDays(lastDay, -(days - 1)), toDay: lastDay };
}
