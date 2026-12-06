import type { EContractStatus } from '@contractflow/contracts-schema';
import type { DashboardContractRow } from './dashboard-contract-row.interface';

/** Injection token for the company dashboard's contract read port. */
export const COMPANY_DASHBOARD_READER = Symbol('COMPANY_DASHBOARD_READER');

/** Dated windows for the portfolio figures. */
export interface ICompanyPortfolioWindow {
  /** Changes before this instant leave an active contract stalled. */
  stalledBefore: Date;
  /** Calendar dates, YYYY-MM-DD. */
  today: string;
  expiryLimit: string;
  dueLimit: string;
}

export interface ICompanyPortfolioCounts {
  stalledContractCount: number;
  nonCompliantContractorCount: number;
  complianceAttentionCount: number;
  overduePaymentCount: number;
  invoicesDueSoonCount: number;
  openIncidentCount: number;
  contractsNeedingAttentionCount: number;
}

/**
 * The contract figures a company administrator's dashboard reads, always
 * for the one company named. Implemented by `ContractPartyRepository`.
 */
export interface ICompanyDashboardReader {
  countCompanyContracts(
    companyId: string,
    status?: EContractStatus,
  ): Promise<number>;
  countExpiringCompanyContracts(
    companyId: string,
    today: string,
    expiryLimit: string,
  ): Promise<number>;
  findExpiringCompanyContracts(
    companyId: string,
    today: string,
    expiryLimit: string,
    limit: number,
  ): Promise<DashboardContractRow[]>;
  findRecentlyUpdatedCompanyContracts(
    companyId: string,
    updatedSince: Date,
    limit: number,
  ): Promise<DashboardContractRow[]>;
  getCompanyPortfolioCounts(
    companyId: string,
    window: ICompanyPortfolioWindow,
  ): Promise<ICompanyPortfolioCounts>;
}
