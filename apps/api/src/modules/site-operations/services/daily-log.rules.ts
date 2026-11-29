import { BadRequestException } from '@nestjs/common';
import {
  ESiteDailyLogStatus,
  type SiteDailyLogCalendarDay,
  type SiteDailyLogEquipmentLine,
  type SiteDailyLogLabourLine,
  type SiteDailyLogVisitorLine,
} from '@contractflow/contracts-schema';

/**
 * Pure rules of daily site logs (decisions of 29 November 2026). No
 * persistence: the service loads and locks the records, these decide.
 */

export const MAX_CALENDAR_DAYS = 92;
export const MAX_LINES = 100;
export const MAX_ATTACHMENTS = 30;

/** `YYYY-MM-DD` plus days, in calendar arithmetic. */
export function addDays(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Every day from `from` to `to`, both included. */
export function daysBetween(from: string, to: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}

/**
 * A log is for a day of the contract that has come: not before its start
 * date, not after its (revised) end date, and never in the future.
 */
export function assertLogDay(
  logDate: string,
  terms: { startDate: string; endDate: string; today: string },
): void {
  if (logDate > terms.today) {
    throw new BadRequestException(
      'A daily log can’t be written for a day that hasn’t come yet.',
    );
  }
  if (logDate < terms.startDate) {
    throw new BadRequestException(
      'A daily log can’t be written for a day before the contract started.',
    );
  }
  if (logDate > terms.endDate) {
    throw new BadRequestException(
      'A daily log can’t be written for a day after the contract’s end date.',
    );
  }
}

/** `HH:MM` (00:00 to 23:59) to minutes, or null. */
export function timeOfDay(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** Trimmed lines, checked beyond what the request DTO already checks. */
export function cleanLines(input: {
  labour?: SiteDailyLogLabourLine[];
  equipment?: SiteDailyLogEquipmentLine[];
  visitors?: SiteDailyLogVisitorLine[];
}) {
  const text = (value: string | null | undefined) => value?.trim() || null;
  const labour = input.labour?.map((line) => ({
    trade: line.trade.trim(),
    workerCount: line.workerCount,
    minutesWorked: line.minutesWorked,
    remarks: text(line.remarks),
  }));
  const equipment = input.equipment?.map((line) => {
    if (line.minutesOperated + line.minutesIdle > 1440) {
      throw new BadRequestException(
        `“${line.equipmentName}” can’t operate and stand idle for more than 24 hours in a day.`,
      );
    }
    return {
      equipmentName: line.equipmentName.trim(),
      equipmentTag: text(line.equipmentTag),
      quantity: line.quantity,
      minutesOperated: line.minutesOperated,
      minutesIdle: line.minutesIdle,
      condition: line.condition,
      remarks: text(line.remarks),
    };
  });
  const visitors = input.visitors?.map((line) => {
    const timeIn = timeOfDay(line.timeIn);
    const timeOut = line.timeOut ? timeOfDay(line.timeOut) : null;
    if (timeIn === null || (line.timeOut && timeOut === null)) {
      throw new BadRequestException('Visitor times must be HH:MM.');
    }
    if (timeOut !== null && timeOut < timeIn) {
      throw new BadRequestException(
        `${line.firstName} ${line.lastName} can’t leave before arriving.`,
      );
    }
    return {
      firstName: line.firstName.trim(),
      lastName: line.lastName.trim(),
      organization: text(line.organization),
      purpose: text(line.purpose),
      timeIn: line.timeIn.slice(0, 5),
      timeOut: line.timeOut ? line.timeOut.slice(0, 5) : null,
    };
  });
  return { labour, equipment, visitors };
}

/** The calendar's range: in order, at most 92 days. */
export function calendarRange(requested: { fromDay: string; toDay: string }): {
  fromDay: string;
  toDay: string;
} {
  if (requested.fromDay > requested.toDay) {
    throw new BadRequestException('The calendar must start before it ends.');
  }
  if (
    daysBetween(requested.fromDay, requested.toDay).length > MAX_CALENDAR_DAYS
  ) {
    throw new BadRequestException(
      `The calendar can show at most ${MAX_CALENDAR_DAYS} days at a time.`,
    );
  }
  return requested;
}

interface CalendarLog {
  id: string;
  contractSiteId: string;
  logDate: string;
  status: ESiteDailyLogStatus;
}

/**
 * One entry per active site and day. A day is missing when it has come,
 * lies within the contract and the site's own life, and has no submitted
 * log. Every calendar day counts (decision of 29 November 2026).
 */
export function buildCalendar(input: {
  fromDay: string;
  toDay: string;
  today: string;
  contract: { startDate: string; endDate: string };
  sites: Array<{ id: string; firstDay: string }>;
  logs: CalendarLog[];
}): SiteDailyLogCalendarDay[] {
  const byDay = new Map<string, CalendarLog[]>();
  for (const log of input.logs) {
    if (log.status === ESiteDailyLogStatus.SUPERSEDED) continue;
    const key = `${log.contractSiteId}|${log.logDate}`;
    byDay.set(key, [...(byDay.get(key) ?? []), log]);
  }
  const days: SiteDailyLogCalendarDay[] = [];
  for (const logDate of daysBetween(input.fromDay, input.toDay)) {
    for (const site of input.sites) {
      const logs = byDay.get(`${site.id}|${logDate}`) ?? [];
      // A submitted log wins over an open draft for the same day.
      const current =
        logs.find(({ status }) => status === ESiteDailyLogStatus.SUBMITTED) ??
        logs[0] ??
        null;
      const due =
        logDate <= input.today &&
        logDate >= input.contract.startDate &&
        logDate <= input.contract.endDate &&
        logDate >= site.firstDay;
      days.push({
        logDate,
        contractSiteId: site.id,
        logId: current?.id ?? null,
        status: current?.status ?? null,
        missing:
          due &&
          !logs.some(({ status }) => status === ESiteDailyLogStatus.SUBMITTED),
      });
    }
  }
  return days;
}
