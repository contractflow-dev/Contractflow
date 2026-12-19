import type {
  ECurrencyCode,
  EContractStatus,
  EPartyType,
} from '@contractflow/contracts-schema';

/** Injection token for the read of a company's visible contracts by id. */
export const CONTRACT_PORTFOLIO_READER = Symbol('CONTRACT_PORTFOLIO_READER');

/**
 * Who is reading, built only from a verified membership. The same rule as
 * `IContractVisibilityScope`: an active role on the company's party, or
 * Company Administrator oversight when `includeCompanyAdminOversight` is set.
 */
export interface IContractPortfolioScope {
  companyId: string;
  companyUserId: string;
  includeCompanyAdminOversight: boolean;
}

/** A visible, unarchived contract and the reading company's party on it. */
export interface IPortfolioContractRecord {
  id: string;
  referenceNumber: string;
  title: string;
  status: EContractStatus;
  currencyCode: ECurrencyCode;
  /** Minor units, as a decimal integer string. */
  currentValueMinor: string;
  /** The reading company's own `contract_party` row. */
  partyId: string;
  partyType: EPartyType;
}

/** A visible, active contract. */
export interface IActiveContractRecord {
  id: string;
  referenceNumber: string;
  title: string;
  /** `YYYY-MM-DD`: the revised end date where there is one. */
  endDate: string;
}

/**
 * Narrows a set of contract ids to the ones the reader may see, so other
 * modules can show contracts they hold ids for without reading contract
 * tables. Implemented by `ContractRepository`.
 */
export interface IContractPortfolioReader {
  /** Every visible contract among `contractIds`, by reference number. */
  findVisiblePortfolio(
    scope: IContractPortfolioScope,
    contractIds: string[],
  ): Promise<IPortfolioContractRecord[]>;
  /** One page of them, with the total across all pages. */
  pageVisiblePortfolio(
    scope: IContractPortfolioScope,
    contractIds: string[],
    page: { skip: number; take: number },
  ): Promise<{ items: IPortfolioContractRecord[]; total: number }>;
  /** Every visible, active, unarchived contract, by reference number. */
  findActive(scope: IContractPortfolioScope): Promise<IActiveContractRecord[]>;
}
