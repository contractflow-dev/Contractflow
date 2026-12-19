import { EStatus } from '@contractflow/contracts-schema';
import { FULL_BPS } from './milestone-workflow.rules';

/** Work may trail the plan by this much before a contract is behind. */
export const BEHIND_AFTER_BPS = 1_000;

const DAY_MS = 24 * 60 * 60 * 1000;

/** What a stage adds to its contract's progress. */
export interface StageProgressInput {
  weightBps: number;
  status: EStatus;
  /** Null on older stages, which apply. */
  isApplicable: boolean | null;
  /** Its milestones' client-approved progress, in bps of the stage. */
  approvedBps: number;
}

/** A stage counts when it applies to the contract and isn't cancelled. */
export function stageCounts(
  stage: Pick<StageProgressInput, 'status' | 'isApplicable'>,
): boolean {
  return (stage.isApplicable ?? true) && stage.status !== EStatus.CANCELLED;
}

/** A completed stage counts in full, another by its approved milestones. */
export function stageProgressBps(
  stage: Pick<StageProgressInput, 'status' | 'approvedBps'>,
): number {
  return stage.status === EStatus.COMPLETED ? FULL_BPS : stage.approvedBps;
}

/**
 * A contract's lifecycle progress (decision D-6): each stage that counts,
 * weighted against those stages' own total, so it still reaches 10,000 when
 * every counted stage is done. The one rule for the Project workspace and
 * the company dashboard, so they always agree.
 */
export function lifecycleProgress(stages: readonly StageProgressInput[]): {
  lifecycleProgressBps: number;
  countedWeightBps: number;
} {
  let countedWeightBps = 0;
  let earned = 0;
  for (const stage of stages) {
    if (!stageCounts(stage)) continue;
    countedWeightBps += stage.weightBps;
    earned += stage.weightBps * stageProgressBps(stage);
  }
  return {
    lifecycleProgressBps:
      countedWeightBps === 0 ? 0 : Math.floor(earned / countedWeightBps),
    countedWeightBps,
  };
}

/**
 * What the plan calls for by `today`: each stage that counts is expected to
 * advance evenly from its planned start to its planned end, weighted as in
 * `lifecycleProgress`. Null when no counted stage has weight.
 */
export function expectedProgressBps(
  stages: ReadonlyArray<
    Pick<StageProgressInput, 'weightBps' | 'status' | 'isApplicable'> & {
      plannedStartDate: string;
      plannedEndDate: string;
    }
  >,
  today: string,
): number | null {
  let weight = 0;
  let expected = 0;
  for (const stage of stages) {
    if (!stageCounts(stage)) continue;
    weight += stage.weightBps;
    expected +=
      stage.weightBps *
      timeElapsedBps(stage.plannedStartDate, stage.plannedEndDate, today);
  }
  return weight === 0 ? null : Math.floor(expected / weight);
}

/**
 * The share of a period that has passed by `today`, from 0 until it starts to
 * 10,000 from its end day. All three are `YYYY-MM-DD`.
 */
export function timeElapsedBps(
  startDate: string,
  endDate: string,
  today: string,
): number {
  const day = (value: string) => Date.parse(`${value}T00:00:00.000Z`) / DAY_MS;
  const [start, end, now] = [day(startDate), day(endDate), day(today)];
  if (now >= end) return FULL_BPS;
  if (now <= start) return 0;
  return Math.floor(((now - start) * FULL_BPS) / (end - start));
}
