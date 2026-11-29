import { describe, expect, it } from 'vitest';
import {
  EEquipmentCondition,
  ESiteDailyLogStatus,
} from '@contractflow/contracts-schema';
import {
  addDays,
  assertLogDay,
  buildCalendar,
  calendarRange,
  cleanLines,
  daysBetween,
  timeOfDay,
} from './daily-log.rules';

const terms = {
  startDate: '2027-01-04',
  endDate: '2027-12-31',
  today: '2027-01-10',
};

describe('log days', () => {
  it('takes a day of the contract that has come', () => {
    expect(() => assertLogDay('2027-01-10', terms)).not.toThrow();
    expect(() => assertLogDay('2027-01-04', terms)).not.toThrow();
  });

  it('refuses the future, and days outside the contract', () => {
    expect(() => assertLogDay('2027-01-11', terms)).toThrow(/hasn’t come yet/);
    expect(() => assertLogDay('2027-01-03', terms)).toThrow(
      /before the contract started/,
    );
    expect(() =>
      assertLogDay('2028-01-01', { ...terms, today: '2028-02-01' }),
    ).toThrow(/after the contract’s end date/);
  });

  it('counts calendar days', () => {
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(daysBetween('2027-01-30', '2027-02-02')).toEqual([
      '2027-01-30',
      '2027-01-31',
      '2027-02-01',
      '2027-02-02',
    ]);
  });

  it('limits the calendar to 92 days, in order', () => {
    expect(() =>
      calendarRange({ fromDay: '2027-01-01', toDay: '2027-04-02' }),
    ).not.toThrow();
    expect(() =>
      calendarRange({ fromDay: '2027-01-01', toDay: '2027-04-03' }),
    ).toThrow(/92 days/);
    expect(() =>
      calendarRange({ fromDay: '2027-02-01', toDay: '2027-01-01' }),
    ).toThrow(/start before/);
  });
});

describe('the calendar (every calendar day counts)', () => {
  const sites = [
    { id: 'site-a', firstDay: '2027-01-04' },
    { id: 'site-b', firstDay: '2027-01-09' },
  ];

  it('flags every passed day with no submitted log, per site', () => {
    const days = buildCalendar({
      fromDay: '2027-01-08',
      toDay: '2027-01-11',
      today: '2027-01-10',
      contract: terms,
      sites,
      logs: [
        {
          id: 'l1',
          contractSiteId: 'site-a',
          logDate: '2027-01-08',
          status: ESiteDailyLogStatus.SUBMITTED,
        },
        {
          id: 'l2',
          contractSiteId: 'site-a',
          logDate: '2027-01-09',
          status: ESiteDailyLogStatus.DRAFT,
        },
      ],
    });
    const missing = days
      .filter(({ missing }) => missing)
      .map(({ contractSiteId, logDate }) => `${contractSiteId} ${logDate}`);
    expect(missing).toEqual([
      // A draft isn't a submitted log.
      'site-a 2027-01-09',
      'site-b 2027-01-09',
      'site-a 2027-01-10',
      'site-b 2027-01-10',
    ]);
    // Site B didn't exist on the 8th; the 11th hasn't come.
    expect(
      days.find(
        (d) => d.contractSiteId === 'site-b' && d.logDate === '2027-01-08',
      )?.missing,
    ).toBe(false);
    expect(days.find((d) => d.logDate === '2027-01-11')?.missing).toBe(false);
    expect(days.find((d) => d.logId === 'l2')?.status).toBe(
      ESiteDailyLogStatus.DRAFT,
    );
  });

  it('shows the submitted log over an open correction, and ignores superseded ones', () => {
    const [day] = buildCalendar({
      fromDay: '2027-01-08',
      toDay: '2027-01-08',
      today: '2027-01-10',
      contract: terms,
      sites: [sites[0]],
      logs: [
        {
          id: 'old',
          contractSiteId: 'site-a',
          logDate: '2027-01-08',
          status: ESiteDailyLogStatus.SUPERSEDED,
        },
        {
          id: 'fix',
          contractSiteId: 'site-a',
          logDate: '2027-01-08',
          status: ESiteDailyLogStatus.DRAFT,
        },
        {
          id: 'cur',
          contractSiteId: 'site-a',
          logDate: '2027-01-08',
          status: ESiteDailyLogStatus.SUBMITTED,
        },
      ],
    });
    expect(day).toMatchObject({
      logId: 'cur',
      status: ESiteDailyLogStatus.SUBMITTED,
      missing: false,
    });
  });
});

describe('lines', () => {
  it('trims text and keeps visitor times as HH:MM', () => {
    const lines = cleanLines({
      labour: [
        {
          trade: ' Welders ',
          workerCount: 4,
          minutesWorked: 480,
          remarks: ' ',
        },
      ],
      visitors: [
        {
          firstName: 'Ada',
          lastName: 'Okafor',
          organization: null,
          purpose: 'Inspection',
          timeIn: '09:00',
          timeOut: '11:30',
        },
      ],
    });
    expect(lines.labour).toEqual([
      { trade: 'Welders', workerCount: 4, minutesWorked: 480, remarks: null },
    ]);
    expect(lines.visitors?.[0]).toMatchObject({
      timeIn: '09:00',
      timeOut: '11:30',
    });
    expect(lines.equipment).toBeUndefined();
  });

  it('refuses a visitor leaving before arriving, and equipment over 24 hours', () => {
    expect(() =>
      cleanLines({
        visitors: [
          {
            firstName: 'A',
            lastName: 'B',
            organization: null,
            purpose: null,
            timeIn: '12:00',
            timeOut: '11:00',
          },
        ],
      }),
    ).toThrow(/leave before arriving/);
    expect(() =>
      cleanLines({
        equipment: [
          {
            equipmentName: 'Crane',
            equipmentTag: null,
            quantity: 1,
            minutesOperated: 1000,
            minutesIdle: 500,
            condition: EEquipmentCondition.GOOD,
            remarks: null,
          },
        ],
      }),
    ).toThrow(/24 hours/);
  });

  it('reads times of day', () => {
    expect(timeOfDay('00:00')).toBe(0);
    expect(timeOfDay('23:59')).toBe(1439);
    expect(timeOfDay('24:00')).toBeNull();
  });
});
