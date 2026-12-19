import type { StageProgressInput } from '../services/contract-progress.rules';

/** Injection token for stage progress across several contracts. */
export const COMPANY_PROGRESS_READER = Symbol('COMPANY_PROGRESS_READER');

export interface IContractStageProgress extends StageProgressInput {
  contractId: string;
  /** `YYYY-MM-DD`. */
  plannedStartDate: string;
  plannedEndDate: string;
}

export interface ICompanyProgressReader {
  /** Every stage of the given contracts, with its approved progress. */
  stagesOf(contractIds: string[]): Promise<IContractStageProgress[]>;
}
