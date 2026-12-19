import { EStatus } from '@contractflow/contracts-schema';
import { describe, expect, it } from 'vitest';
import {
  expectedProgressBps,
  lifecycleProgress,
  timeElapsedBps,
  type StageProgressInput,
} from './contract-progress.rules';

const stage = (
  overrides: Partial<StageProgressInput> = {},
): StageProgressInput => ({
  weightBps: 5000,
  status: EStatus.IN_PROGRESS,
  isApplicable: true,
  approvedBps: 0,
  ...overrides,
});

describe('lifecycleProgress', () => {
  it('weights stages by approved work, counting a completed one in full', () => {
    expect(
      lifecycleProgress([
        stage({ weightBps: 2500, status: EStatus.COMPLETED }),
        stage({ weightBps: 7500, approvedBps: 4000 }),
      ]),
    ).toEqual({ lifecycleProgressBps: 5500, countedWeightBps: 10_000 });
  });

  it('leaves out cancelled stages and those that don’t apply', () => {
    expect(
      lifecycleProgress([
        stage({ weightBps: 2000, approvedBps: 5000 }),
        stage({ status: EStatus.CANCELLED, approvedBps: 10_000 }),
        stage({ isApplicable: false, approvedBps: 10_000 }),
      ]),
    ).toEqual({ lifecycleProgressBps: 5000, countedWeightBps: 2000 });
  });

  it('counts older stages, which have no applicability', () => {
    expect(
      lifecycleProgress([stage({ isApplicable: null, approvedBps: 1234 })])
        .lifecycleProgressBps,
    ).toBe(1234);
  });

  it('is 0 of nothing without a counted stage', () => {
    expect(lifecycleProgress([])).toEqual({
      lifecycleProgressBps: 0,
      countedWeightBps: 0,
    });
  });
});

describe('expectedProgressBps', () => {
  const planned = (
    weightBps: number,
    plannedStartDate: string,
    plannedEndDate: string,
    overrides: Partial<StageProgressInput> = {},
  ) => ({
    ...stage({ weightBps, ...overrides }),
    plannedStartDate,
    plannedEndDate,
  });

  it('expects ended stages in full, running ones in part and later ones not at all', () => {
    expect(
      expectedProgressBps(
        [
          planned(1000, '2026-01-01', '2026-01-31'),
          planned(2000, '2026-02-01', '2026-02-11'),
          planned(7000, '2026-03-01', '2026-12-31'),
        ],
        '2026-02-06',
      ),
    ).toBe(2000);
  });

  it('leaves out the stages that progress leaves out', () => {
    expect(
      expectedProgressBps(
        [
          planned(5000, '2027-01-01', '2027-02-01'),
          planned(5000, '2026-01-01', '2026-01-31', {
            status: EStatus.CANCELLED,
          }),
          planned(5000, '2026-01-01', '2026-01-31', { isApplicable: false }),
        ],
        '2026-06-01',
      ),
    ).toBe(0);
  });

  it('is null without a weighted stage', () => {
    expect(expectedProgressBps([], '2026-06-01')).toBeNull();
    expect(
      expectedProgressBps(
        [planned(0, '2026-01-01', '2026-01-31')],
        '2026-06-01',
      ),
    ).toBeNull();
  });
});

describe('timeElapsedBps', () => {
  it.each([
    ['before the start', '2026-01-01', '2026-01-11', '2025-12-01', 0],
    ['on the start day', '2026-01-01', '2026-01-11', '2026-01-01', 0],
    ['part way', '2026-01-01', '2026-01-11', '2026-01-04', 3000],
    ['on the end day', '2026-01-01', '2026-01-11', '2026-01-11', 10_000],
    ['after the end', '2026-01-01', '2026-01-11', '2027-01-01', 10_000],
    ['a one-day stage', '2026-01-01', '2026-01-01', '2026-01-01', 10_000],
    ['one day before it', '2026-01-02', '2026-01-02', '2026-01-01', 0],
  ])('%s', (_name, start, end, today, expected) => {
    expect(timeElapsedBps(start, end, today)).toBe(expected);
  });
});
