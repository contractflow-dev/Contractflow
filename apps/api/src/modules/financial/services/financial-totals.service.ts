import { Inject, Injectable } from '@nestjs/common';
import {
  FINANCIAL_TOTALS_READER,
  type IFinancialTotalsReader,
  type IPartyFinancialTotals,
} from '../interface/financial-totals-persistence.interface';

export type { IPartyFinancialTotals };

/**
 * Invoice and payment totals for other modules, by contract party, so they
 * never read finance tables themselves.
 *
 * It decides nothing about access: callers pass only the party ids of
 * contracts the reader may see (for example from `ContractPortfolioService`).
 */
@Injectable()
export class FinancialTotalsService {
  constructor(
    @Inject(FINANCIAL_TOTALS_READER)
    private readonly totals: IFinancialTotalsReader,
  ) {}

  totalsForParties(partyIds: string[]): Promise<IPartyFinancialTotals[]> {
    if (partyIds.length === 0) return Promise.resolve([]);
    return this.totals.totalsForParties([...new Set(partyIds)]);
  }
}
