import {
  EContractStatus,
  EPartyType,
  toMinorAmount,
  type ContractGroupCurrencyTotals,
  type ContractGroupFinancials,
  type ContractGroupStatusCount,
  type ECurrencyCode,
} from '@contractflow/contracts-schema';
import type { IPortfolioContractRecord } from '../../contract/services/contract-portfolio.service';
import type { IPartyFinancialTotals } from '../../financial/services/financial-totals.service';

type Side = 'awarding' | 'awarded';

interface FinancialTally {
  contractCount: number;
  contractValue: bigint;
  invoiced: bigint;
  approved: bigint;
  paid: bigint;
  outstanding: bigint;
}

const emptyTally = (): FinancialTally => ({
  contractCount: 0,
  contractValue: 0n,
  invoiced: 0n,
  approved: 0n,
  paid: 0n,
  outstanding: 0n,
});

const toFinancials = (tally: FinancialTally): ContractGroupFinancials => ({
  contractCount: tally.contractCount,
  contractValueMinor: toMinorAmount(tally.contractValue),
  invoicedMinor: toMinorAmount(tally.invoiced),
  approvedMinor: toMinorAmount(tally.approved),
  paidMinor: toMinorAmount(tally.paid),
  outstandingMinor: toMinorAmount(tally.outstanding),
});

/**
 * The company's side: invoices billed to its party are amounts it pays out,
 * invoices its party issued are amounts it receives.
 */
const sideOfDirection = (
  direction: IPartyFinancialTotals['direction'],
): Side => (direction === 'billed' ? 'awarding' : 'awarded');

const sideOfParty = (partyType: EPartyType): Side =>
  partyType === EPartyType.AWARDING ? 'awarding' : 'awarded';

/**
 * A group's financial totals per currency, from the contracts the reader may see and
 * their parties' invoice totals. Amounts in different currencies are never
 * added together; each currency is its own row, in code order.
 */
export function groupTotals(
  contracts: readonly IPortfolioContractRecord[],
  totals: readonly IPartyFinancialTotals[],
): ContractGroupCurrencyTotals[] {
  const byCurrency = new Map<ECurrencyCode, Record<Side, FinancialTally>>();
  const tallyFor = (currency: ECurrencyCode, side: Side): FinancialTally => {
    let row = byCurrency.get(currency);
    if (!row) {
      row = { awarding: emptyTally(), awarded: emptyTally() };
      byCurrency.set(currency, row);
    }
    return row[side];
  };

  for (const contract of contracts) {
    const tally = tallyFor(
      contract.currencyCode,
      sideOfParty(contract.partyType),
    );
    tally.contractCount += 1;
    tally.contractValue += BigInt(contract.currentValueMinor);
  }
  for (const record of totals) {
    const tally = tallyFor(
      record.currencyCode,
      sideOfDirection(record.direction),
    );
    tally.invoiced += BigInt(record.invoicedMinor);
    tally.approved += BigInt(record.approvedMinor);
    tally.paid += BigInt(record.paidMinor);
    tally.outstanding += BigInt(record.outstandingMinor);
  }

  return [...byCurrency.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currencyCode, sides]) => ({
      currencyCode,
      awarding: toFinancials(sides.awarding),
      awarded: toFinancials(sides.awarded),
    }));
}

const STATUS_ORDER = Object.values(EContractStatus);

/** How many contracts are in each status, in lifecycle order, zeros left out. */
export function statusCounts(
  contracts: readonly IPortfolioContractRecord[],
): ContractGroupStatusCount[] {
  const counts = new Map<EContractStatus, number>();
  for (const { status } of contracts) {
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }
  return STATUS_ORDER.filter((status) => counts.has(status)).map((status) => ({
    status,
    count: counts.get(status) ?? 0,
  }));
}

/**
 * What each contract's party has paid out or received: the paid total of the
 * direction that matches its side, in the contract's currency.
 */
export function paidByParty(
  contracts: readonly IPortfolioContractRecord[],
  totals: readonly IPartyFinancialTotals[],
): Map<string, bigint> {
  const sideOf = new Map(
    contracts.map((contract) => [contract.partyId, contract] as const),
  );
  const paid = new Map<string, bigint>();
  for (const record of totals) {
    const contract = sideOf.get(record.partyId);
    if (
      !contract ||
      record.currencyCode !== contract.currencyCode ||
      sideOfDirection(record.direction) !== sideOfParty(contract.partyType)
    ) {
      continue;
    }
    paid.set(
      record.partyId,
      (paid.get(record.partyId) ?? 0n) + BigInt(record.paidMinor),
    );
  }
  return paid;
}
