import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  EContractStatus,
  type ICompanyDashboardContractResponse,
  type ICompanyDashboardResponse,
} from '@contractflow/contracts-schema';
import { CompanyService } from '../../identity/services/company/company.service';
import type { DashboardContractRow } from '../interfaces/dashboard-contract-row.interface';
import {
  COMPANY_DASHBOARD_READER,
  type ICompanyDashboardReader,
} from '../interfaces/company-dashboard-persistence.interface';

const COMPANY_DASHBOARD_RECENT_WINDOW_DAYS = 30;
const COMPANY_DASHBOARD_CONTRACT_LIMIT = 5;
/** An active contract with no recorded change for this long is stalled. */
const COMPANY_DASHBOARD_STALLED_AFTER_DAYS = 14;
/** Finance looks this far ahead for invoices falling due. */
const COMPANY_DASHBOARD_DUE_WINDOW_DAYS = 30;

/**
 * The company administrator's dashboard: identity's overview of the company
 * and its members, plus the company's contract portfolio. It lives with
 * contracts because contracts depend on identity, never the other way round.
 */
@Injectable()
export class CompanyDashboardService {
  constructor(
    private readonly configService: ConfigService,
    private readonly companies: CompanyService,
    @Inject(COMPANY_DASHBOARD_READER)
    private readonly contracts: ICompanyDashboardReader,
  ) {}

  async getDashboard(
    userId: string,
    companyId: string,
  ): Promise<ICompanyDashboardResponse> {
    // Checks the caller is an active Company Administrator before any
    // contract figure is read.
    const overview = await this.companies.getAdminOverview(userId, companyId);

    const [totalContractCount, activeContractCount] = await Promise.all([
      this.contracts.countCompanyContracts(companyId),
      this.contracts.countCompanyContracts(companyId, EContractStatus.ACTIVE),
    ]);
    const expiryWindowDays = this.configService.get<number>(
      'COMPANY_DASHBOARD_EXPIRY_WINDOW_DAYS',
      30,
    );
    const now = new Date();
    const today = new Date(now);
    today.setUTCHours(0, 0, 0, 0);
    const expiryLimit = new Date(today);
    expiryLimit.setUTCDate(expiryLimit.getUTCDate() + expiryWindowDays);
    const todayDate = today.toISOString().slice(0, 10);
    const expiryDate = expiryLimit.toISOString().slice(0, 10);
    const [expiringContractCount, expiringContracts] = await Promise.all([
      this.contracts.countExpiringCompanyContracts(
        companyId,
        todayDate,
        expiryDate,
      ),
      this.contracts
        .findExpiringCompanyContracts(
          companyId,
          todayDate,
          expiryDate,
          COMPANY_DASHBOARD_CONTRACT_LIMIT,
        )
        .then((rows) => rows.map(mapDashboardContract)),
    ]);
    const dueLimit = new Date(today);
    dueLimit.setUTCDate(
      dueLimit.getUTCDate() + COMPANY_DASHBOARD_DUE_WINDOW_DAYS,
    );
    const portfolio = await this.contracts.getCompanyPortfolioCounts(
      companyId,
      {
        stalledBefore: new Date(
          now.getTime() - COMPANY_DASHBOARD_STALLED_AFTER_DAYS * 86400000,
        ),
        today: todayDate,
        expiryLimit: expiryDate,
        dueLimit: dueLimit.toISOString().slice(0, 10),
      },
    );
    const recentlyUpdatedContracts = (
      await this.contracts.findRecentlyUpdatedCompanyContracts(
        companyId,
        new Date(
          now.getTime() - COMPANY_DASHBOARD_RECENT_WINDOW_DAYS * 86400000,
        ),
        COMPANY_DASHBOARD_CONTRACT_LIMIT,
      )
    ).map(mapDashboardContract);

    return {
      company: overview.company,
      membership: overview.membership,
      summary: {
        activeMembershipCount: overview.activeMembershipCount,
        pendingInvitationCount: overview.pendingInvitationCount,
        totalContractCount,
        activeContractCount,
        expiringContractCount,
      },
      expiryWindowDays,
      portfolioHealth: {
        stalledAfterDays: COMPANY_DASHBOARD_STALLED_AFTER_DAYS,
        stalledContractCount: portfolio.stalledContractCount,
        nonCompliantContractorCount: portfolio.nonCompliantContractorCount,
        overduePaymentCount: portfolio.overduePaymentCount,
      },
      departments: {
        complianceAttentionCount: portfolio.complianceAttentionCount,
        contractsNeedingAttentionCount:
          portfolio.contractsNeedingAttentionCount,
        openIncidentCount: portfolio.openIncidentCount,
        invoicesDueSoonCount: portfolio.invoicesDueSoonCount,
        dueWindowDays: COMPANY_DASHBOARD_DUE_WINDOW_DAYS,
      },
      expiringContracts,
      recentlyUpdatedContracts,
    };
  }
}

function mapDashboardContract(
  row: DashboardContractRow,
): ICompanyDashboardContractResponse {
  return {
    id: row.id,
    referenceNumber: row.referenceNumber,
    title: row.title,
    status: row.status,
    endDate: toDateOnly(row.endDate),
    updatedAt: toISOString(row.updatedAt),
  };
}

function toDateOnly(value: Date | string | null): string | null {
  if (value === null) return null;
  return value instanceof Date
    ? value.toISOString().slice(0, 10)
    : value.slice(0, 10);
}

function toISOString(value: Date | string): string {
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}
