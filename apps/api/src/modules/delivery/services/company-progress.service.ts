import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import {
  ECompanyRole,
  EStatus,
  type CompanyContractProgress,
  type CompanyContractProgressItem,
} from '@contractflow/contracts-schema';
import { ContractPortfolioService } from '../../contract/services/contract-portfolio.service';
import { CompanyScopeService } from '../../identity/services/company/company-scope.service';
import {
  COMPANY_PROGRESS_READER,
  type ICompanyProgressReader,
  type IContractStageProgress,
} from '../interface/company-progress-persistence.interface';
import {
  BEHIND_AFTER_BPS,
  expectedProgressBps,
  lifecycleProgress,
  stageCounts,
} from './contract-progress.rules';

/** How many contracts the dashboard shows. */
const SHOWN = 5;

/**
 * Progress on the company's active contracts, measured by their stages: work
 * done against what the stages' planned dates call for. For its Company
 * Administrators. They see percentages whatever their contract roles
 * (Company Administrator oversight); the stages and milestones behind them
 * still need a Project role to open.
 */
@Injectable()
export class CompanyProgressService {
  constructor(
    private readonly companyScope: CompanyScopeService,
    private readonly portfolio: ContractPortfolioService,
    @Inject(COMPANY_PROGRESS_READER)
    private readonly reader: ICompanyProgressReader,
  ) {}

  async getProgress(
    userId: string,
    companyId: string,
  ): Promise<CompanyContractProgress> {
    const { membership } = await this.companyScope.contextForUser(
      userId,
      companyId,
    );
    if (membership.companyRole !== ECompanyRole.COMPANY_ADMIN) {
      throw new ForbiddenException(
        'Only company administrators can access dashboard data.',
      );
    }

    const contracts = await this.portfolio.findActive(userId, companyId);
    const stages = new Map<string, IContractStageProgress[]>();
    for (const stage of await this.reader.stagesOf(
      contracts.map(({ id }) => id),
    )) {
      const own = stages.get(stage.contractId);
      if (own) own.push(stage);
      else stages.set(stage.contractId, [stage]);
    }

    const today = new Date().toISOString().slice(0, 10);
    const items = contracts.map((contract): CompanyContractProgressItem => {
      const counted = (stages.get(contract.id) ?? []).filter(stageCounts);
      const expectedBps = expectedProgressBps(counted, today);
      const progressBps =
        expectedBps === null
          ? null
          : lifecycleProgress(counted).lifecycleProgressBps;
      return {
        id: contract.id,
        referenceNumber: contract.referenceNumber,
        title: contract.title,
        endDate: contract.endDate,
        stageCount: counted.length,
        completedStageCount: counted.filter(
          ({ status }) => status === EStatus.COMPLETED,
        ).length,
        progressBps,
        expectedBps,
        isBehind:
          progressBps !== null &&
          expectedBps !== null &&
          expectedBps - progressBps > BEHIND_AFTER_BPS,
      };
    });
    return {
      contracts: items.sort(furthestBehindFirst).slice(0, SHOWN),
      totalCount: items.length,
      behindAfterBps: BEHIND_AFTER_BPS,
    };
  }
}

/** Without stages there is nothing to compare, so those come last. */
function furthestBehindFirst(
  a: CompanyContractProgressItem,
  b: CompanyContractProgressItem,
): number {
  const gap = ({ progressBps, expectedBps }: CompanyContractProgressItem) =>
    progressBps === null || expectedBps === null
      ? -Infinity
      : expectedBps - progressBps;
  const [left, right] = [gap(a), gap(b)];
  if (left !== right) return right > left ? 1 : -1;
  return (
    a.endDate.localeCompare(b.endDate) ||
    a.referenceNumber.localeCompare(b.referenceNumber) ||
    a.id.localeCompare(b.id)
  );
}
