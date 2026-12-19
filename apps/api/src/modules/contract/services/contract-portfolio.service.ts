import { Inject, Injectable } from '@nestjs/common';
import { ECompanyRole } from '@contractflow/contracts-schema';
import { CompanyScopeService } from '../../identity/services/company/company-scope.service';
import {
  CONTRACT_PORTFOLIO_READER,
  type IActiveContractRecord,
  type IContractPortfolioReader,
  type IContractPortfolioScope,
  type IPortfolioContractRecord,
} from '../interfaces/contract-portfolio-persistence.interface';

export type { IActiveContractRecord, IPortfolioContractRecord };

/**
 * Lets other modules show the contracts they hold ids for (a company's
 * contract groups, for instance) without reading contract tables. Every read
 * keeps only the contracts the caller may see, by the usual visibility rule:
 * an active role on the company's party, or Company Administrator oversight.
 * The caller's membership is looked up here, never taken from the caller.
 */
@Injectable()
export class ContractPortfolioService {
  constructor(
    private readonly companyScope: CompanyScopeService,
    @Inject(CONTRACT_PORTFOLIO_READER)
    private readonly contracts: IContractPortfolioReader,
  ) {}

  /** Every visible, unarchived contract among `contractIds`. */
  async findVisible(
    userId: string,
    companyId: string,
    contractIds: string[],
  ): Promise<IPortfolioContractRecord[]> {
    if (contractIds.length === 0) return [];
    return this.contracts.findVisiblePortfolio(
      await this.readerScope(userId, companyId),
      contractIds,
    );
  }

  /** One page of the visible, unarchived contracts among `contractIds`. */
  async pageVisible(
    userId: string,
    companyId: string,
    contractIds: string[],
    page: { skip: number; take: number },
  ): Promise<{ items: IPortfolioContractRecord[]; total: number }> {
    if (contractIds.length === 0) return { items: [], total: 0 };
    return this.contracts.pageVisiblePortfolio(
      await this.readerScope(userId, companyId),
      contractIds,
      page,
    );
  }

  /** The caller's visible active contracts. */
  async findActive(
    userId: string,
    companyId: string,
  ): Promise<IActiveContractRecord[]> {
    return this.contracts.findActive(await this.readerScope(userId, companyId));
  }

  private async readerScope(
    userId: string,
    companyId: string,
  ): Promise<IContractPortfolioScope> {
    const { membership } = await this.companyScope.contextForUser(
      userId,
      companyId,
    );
    return Object.freeze({
      companyId: membership.companyId,
      companyUserId: membership.id,
      includeCompanyAdminOversight:
        membership.companyRole === ECompanyRole.COMPANY_ADMIN,
    });
  }
}
