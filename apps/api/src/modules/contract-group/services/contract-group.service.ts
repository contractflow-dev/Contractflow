import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ECompanyRole,
  toMinorAmount,
  type ContractGroup as ContractGroupResponse,
  type ContractGroupContract,
  type ContractGroupMembership,
  type ContractGroupOverview,
  type CreateContractGroupRequest,
  type IPaginatedResponse,
  type UpdateContractGroupRequest,
} from '@contractflow/contracts-schema';
import {
  pageOffset,
  toPaginatedResponse,
} from '../../../common/application/pagination';
import type { IPageQuery } from '../../../common/application/pagination.interface';
import type { ICompanyScope } from '../../../common/database/repositories/company-scope.interface';
import { ContractAccessService } from '../../contract/services/contract-access.service';
import { ContractPortfolioService } from '../../contract/services/contract-portfolio.service';
import { FinancialTotalsService } from '../../financial/services/financial-totals.service';
import { CompanyScopeService } from '../../identity/services/company/company-scope.service';
import type { ContractGroup } from '../entities/contract-group.entity';
import {
  CONTRACT_GROUP_READER,
  CONTRACT_GROUP_UNIT_OF_WORK,
  type IContractGroupReader,
  type IContractGroupUnitOfWork,
} from '../interfaces/contract-group-persistence.interface';
import { groupTotals, paidByParty, statusCounts } from './contract-group.rules';

/** Who is calling: the session user and the header company. */
export interface ContractGroupCaller {
  userId: string;
  companyId: string;
}

const groupNotFound = () =>
  new NotFoundException('Contract group was not found');
const nameTaken = () =>
  new ConflictException('Your company already has a group with this name.');

/**
 * A company's contract groups and their overview. Groups belong to the
 * header company and are never visible to another company.
 *
 * - Every active member lists the groups, with how many of each group's
 *   contracts they may see.
 * - Only a Company Administrator opens a group's overview and contracts.
 *   It covers every group contract the company is party to (Company
 *   Administrator oversight), as totals: the records behind them still
 *   need a workspace role to open.
 * - Only a Company Administrator creates, renames or deletes groups and
 *   moves contracts between them.
 */
@Injectable()
export class ContractGroupService {
  constructor(
    @Inject(CONTRACT_GROUP_UNIT_OF_WORK)
    private readonly unitOfWork: IContractGroupUnitOfWork,
    @Inject(CONTRACT_GROUP_READER)
    private readonly groups: IContractGroupReader,
    private readonly companyScope: CompanyScopeService,
    private readonly contractAccess: ContractAccessService,
    private readonly portfolio: ContractPortfolioService,
    private readonly financialTotals: FinancialTotalsService,
  ) {}

  async list(
    caller: ContractGroupCaller,
    query: IPageQuery,
  ): Promise<IPaginatedResponse<ContractGroupResponse>> {
    const scope = await this.memberScope(caller);
    const page = await this.groups.page(scope, {
      skip: pageOffset(query),
      take: query.limit,
    });
    const counts = await this.visibleCounts(
      caller,
      scope,
      page.items.map(({ id }) => id),
    );
    return toPaginatedResponse(
      {
        items: page.items.map((group) =>
          toGroupResponse(group, counts.get(group.id) ?? 0),
        ),
        total: page.total,
      },
      query,
    );
  }

  async create(
    caller: ContractGroupCaller,
    body: CreateContractGroupRequest,
  ): Promise<ContractGroupResponse> {
    const { scope, companyUserId } = await this.adminScope(caller);
    const group = await this.unitOfWork.execute(async (context) => {
      if (await context.groups.nameTaken(scope, body.name)) throw nameTaken();
      return context.groups.create(scope, {
        name: body.name,
        description: body.description ?? null,
        createdById: companyUserId,
      });
    });
    return toGroupResponse(group, 0);
  }

  async update(
    caller: ContractGroupCaller,
    groupId: string,
    body: UpdateContractGroupRequest,
  ): Promise<ContractGroupResponse> {
    const { scope } = await this.adminScope(caller);
    const group = await this.unitOfWork.execute(async (context) => {
      if (!(await context.groups.findForUpdate(scope, groupId))) {
        throw groupNotFound();
      }
      if (
        body.name !== undefined &&
        (await context.groups.nameTaken(scope, body.name, groupId))
      ) {
        throw nameTaken();
      }
      return context.groups.update(scope, groupId, {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined
          ? { description: body.description }
          : {}),
      });
    });
    const counts = await this.visibleCounts(caller, scope, [group.id]);
    return toGroupResponse(group, counts.get(group.id) ?? 0);
  }

  /** Deletes the group. Its contracts become ungrouped; nothing else changes. */
  async remove(caller: ContractGroupCaller, groupId: string): Promise<void> {
    const { scope } = await this.adminScope(caller);
    await this.unitOfWork.execute(async (context) => {
      if (!(await context.groups.findForUpdate(scope, groupId))) {
        throw groupNotFound();
      }
      await context.groups.delete(scope, groupId);
    });
  }

  async overview(
    caller: ContractGroupCaller,
    groupId: string,
  ): Promise<ContractGroupOverview> {
    const { scope } = await this.adminScope(caller, VIEW_REFUSED);
    const group = await this.groups.find(scope, groupId);
    if (!group) throw groupNotFound();
    const contracts = await this.portfolio.findVisible(
      caller.userId,
      caller.companyId,
      await this.contractIdsOf(scope, group.id),
    );
    const totals = await this.financialTotals.totalsForParties(
      contracts.map(({ partyId }) => partyId),
    );
    return {
      group: toGroupResponse(group, contracts.length),
      statusCounts: statusCounts(contracts),
      totals: groupTotals(contracts, totals),
    };
  }

  async contracts(
    caller: ContractGroupCaller,
    groupId: string,
    query: IPageQuery,
  ): Promise<IPaginatedResponse<ContractGroupContract>> {
    const { scope } = await this.adminScope(caller, VIEW_REFUSED);
    const group = await this.groups.find(scope, groupId);
    if (!group) throw groupNotFound();
    const page = await this.portfolio.pageVisible(
      caller.userId,
      caller.companyId,
      await this.contractIdsOf(scope, group.id),
      { skip: pageOffset(query), take: query.limit },
    );
    const paid = paidByParty(
      page.items,
      await this.financialTotals.totalsForParties(
        page.items.map(({ partyId }) => partyId),
      ),
    );
    return toPaginatedResponse(
      {
        items: page.items.map((contract) => ({
          id: contract.id,
          referenceNumber: contract.referenceNumber,
          title: contract.title,
          status: contract.status,
          partyType: contract.partyType,
          currencyCode: contract.currencyCode,
          currentValueMinor: contract.currentValueMinor,
          paidMinor: toMinorAmount(paid.get(contract.partyId) ?? 0n),
        })),
        total: page.total,
      },
      query,
    );
  }

  /** The group the header contract is in, for a reader who may see it. */
  async membership(
    caller: ContractGroupCaller,
    contractId: string,
  ): Promise<ContractGroupMembership> {
    const { scope } = await this.contractAccess.authorizeContractOversight(
      caller.userId,
      caller.companyId,
      contractId,
    );
    return {
      group: await this.groups.groupOfContract(
        { companyId: scope.companyId },
        scope.contractId,
      ),
    };
  }

  /** Puts the header contract in a group, moving it out of any other. */
  async assign(
    caller: ContractGroupCaller,
    contractId: string,
    groupId: string,
  ): Promise<ContractGroupMembership> {
    const { scope, companyUserId } = await this.contractAdmin(
      caller,
      contractId,
    );
    const companyScope = { companyId: scope.companyId };
    const group = await this.unitOfWork.execute(async (context) => {
      const target = await context.groups.findForUpdate(companyScope, groupId);
      if (!target) throw groupNotFound();
      const member = await context.members.findForUpdate(
        companyScope,
        scope.contractId,
      );
      if (!member) {
        await context.members.create(companyScope, {
          groupId: target.id,
          contractId: scope.contractId,
          addedById: companyUserId,
        });
      } else if (member.groupId !== target.id) {
        await context.members.move(
          companyScope,
          member.id,
          target.id,
          companyUserId,
        );
      }
      return { id: target.id, name: target.name };
    });
    return { group };
  }

  /** Takes the header contract out of its group, if it is in one. */
  async unassign(
    caller: ContractGroupCaller,
    contractId: string,
  ): Promise<void> {
    const { scope } = await this.contractAdmin(caller, contractId);
    await this.unitOfWork.execute((context) =>
      context.members.delete({ companyId: scope.companyId }, scope.contractId),
    );
  }

  /**
   * Visibility first, so a hidden contract answers 404 like a missing one;
   * then the Company Administrator check.
   */
  private async contractAdmin(caller: ContractGroupCaller, contractId: string) {
    const access = await this.contractAccess.authorizeContractOversight(
      caller.userId,
      caller.companyId,
      contractId,
    );
    if (!access.isCompanyAdmin) throw adminOnly();
    return { scope: access.scope, companyUserId: access.companyUserId };
  }

  private async memberScope(
    caller: ContractGroupCaller,
  ): Promise<ICompanyScope> {
    const { companyId } = await this.companyScope.contextForUser(
      caller.userId,
      caller.companyId,
    );
    return Object.freeze({ companyId });
  }

  private async adminScope(
    caller: ContractGroupCaller,
    refusal = MANAGE_REFUSED,
  ): Promise<{ scope: ICompanyScope; companyUserId: string }> {
    const { companyId, membership } = await this.companyScope.contextForUser(
      caller.userId,
      caller.companyId,
    );
    if (membership.companyRole !== ECompanyRole.COMPANY_ADMIN) {
      throw new ForbiddenException(refusal);
    }
    return {
      scope: Object.freeze({ companyId }),
      companyUserId: membership.id,
    };
  }

  private async contractIdsOf(
    scope: ICompanyScope,
    groupId: string,
  ): Promise<string[]> {
    return (await this.groups.contractIdsOf(scope, [groupId])).map(
      ({ contractId }) => contractId,
    );
  }

  /** How many of each group's contracts the caller may see. */
  private async visibleCounts(
    caller: ContractGroupCaller,
    scope: ICompanyScope,
    groupIds: string[],
  ): Promise<Map<string, number>> {
    const rows = await this.groups.contractIdsOf(scope, groupIds);
    const visible = new Set(
      (
        await this.portfolio.findVisible(
          caller.userId,
          caller.companyId,
          rows.map(({ contractId }) => contractId),
        )
      ).map(({ id }) => id),
    );
    const counts = new Map<string, number>();
    for (const { groupId, contractId } of rows) {
      if (visible.has(contractId)) {
        counts.set(groupId, (counts.get(groupId) ?? 0) + 1);
      }
    }
    return counts;
  }
}

const MANAGE_REFUSED =
  'Only a Company Administrator can manage contract groups.';
const VIEW_REFUSED =
  'Only a Company Administrator can view a group’s overview and contracts.';

function adminOnly(): ForbiddenException {
  return new ForbiddenException(MANAGE_REFUSED);
}

function toGroupResponse(
  group: ContractGroup,
  contractCount: number,
): ContractGroupResponse {
  return {
    id: group.id,
    name: group.name,
    description: group.description,
    contractCount,
    createdAt: new Date(group.createdAt).toISOString(),
    updatedAt: new Date(group.updatedAt).toISOString(),
  };
}
