import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  ECompanyRole,
  ECurrencyCode,
  EContractStatus,
  EPartyType,
} from '@contractflow/contracts-schema';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { ContractAccessService } from '../../contract/services/contract-access.service';
import type {
  ContractPortfolioService,
  IPortfolioContractRecord,
} from '../../contract/services/contract-portfolio.service';
import type { FinancialTotalsService } from '../../financial/services/financial-totals.service';
import type { CompanyScopeService } from '../../identity/services/company/company-scope.service';
import type { ContractGroup } from '../entities/contract-group.entity';
import type {
  IContractGroupContext,
  IContractGroupReader,
  IContractGroupUnitOfWork,
} from '../interfaces/contract-group-persistence.interface';
import { ContractGroupService } from './contract-group.service';

const companyId = '01JCOMPANY00000000000000000';
const caller = { userId: 'user-1', companyId };
const query = { page: 1, limit: 20 };

const group = (overrides: Partial<ContractGroup> = {}): ContractGroup =>
  ({
    id: 'group-1',
    companyId,
    name: 'Lagos site',
    description: null,
    createdById: 'member-1',
    createdAt: new Date('2026-12-01T00:00:00Z'),
    updatedAt: new Date('2026-12-01T00:00:00Z'),
    ...overrides,
  }) as ContractGroup;

const visible = (id: string, partyId: string): IPortfolioContractRecord => ({
  id,
  referenceNumber: id.toUpperCase(),
  title: id,
  status: EContractStatus.ACTIVE,
  currencyCode: ECurrencyCode.NGN,
  currentValueMinor: '100',
  partyId,
  partyType: EPartyType.AWARDED,
});

describe('ContractGroupService', () => {
  let service: ContractGroupService;
  let context: {
    groups: Record<keyof IContractGroupContext['groups'], Mock>;
    members: Record<keyof IContractGroupContext['members'], Mock>;
    audit: { append: Mock };
  };
  /** The audit entries written, by action. */
  const audited = () => context.audit.append.mock.calls.map(([entry]) => entry);
  let reader: Record<keyof IContractGroupReader, Mock>;
  let companyScope: { contextForUser: Mock };
  let contractAccess: { authorizeContractOversight: Mock };
  let portfolio: { findVisible: Mock; pageVisible: Mock };
  let financialTotals: { totalsForParties: Mock };

  const asRole = (companyRole: ECompanyRole) =>
    companyScope.contextForUser.mockResolvedValue({
      companyId,
      membership: { id: 'member-1', companyId, companyRole },
    });

  beforeEach(() => {
    context = {
      groups: {
        findForUpdate: vi.fn().mockResolvedValue(group()),
        nameTaken: vi.fn().mockResolvedValue(false),
        create: vi.fn().mockResolvedValue(group()),
        update: vi.fn().mockResolvedValue(group({ name: 'Renamed' })),
        delete: vi.fn().mockResolvedValue(undefined),
      },
      members: {
        findForUpdate: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue(undefined),
        move: vi.fn().mockResolvedValue(undefined),
        delete: vi.fn().mockResolvedValue(undefined),
        countInGroup: vi.fn().mockResolvedValue(3),
      },
      audit: { append: vi.fn().mockResolvedValue(undefined) },
    };
    const unitOfWork: IContractGroupUnitOfWork = {
      execute: (operation) =>
        operation(context as unknown as IContractGroupContext),
    };
    reader = {
      page: vi.fn().mockResolvedValue({ items: [group()], total: 1 }),
      find: vi.fn().mockResolvedValue(group()),
      contractIdsOf: vi.fn().mockResolvedValue([
        { groupId: 'group-1', contractId: 'c-1' },
        { groupId: 'group-1', contractId: 'c-hidden' },
      ]),
      groupOfContract: vi.fn().mockResolvedValue(null),
    };
    companyScope = { contextForUser: vi.fn() };
    asRole(ECompanyRole.COMPANY_ADMIN);
    contractAccess = {
      authorizeContractOversight: vi.fn().mockResolvedValue({
        scope: { companyId, contractId: 'c-1' },
        isCompanyAdmin: true,
        companyUserId: 'member-1',
        contract: { id: 'c-1', referenceNumber: 'CF-001', title: 'Jetty' },
      }),
    };
    portfolio = {
      findVisible: vi.fn().mockResolvedValue([visible('c-1', 'p-1')]),
      pageVisible: vi
        .fn()
        .mockResolvedValue({ items: [visible('c-1', 'p-1')], total: 1 }),
    };
    financialTotals = { totalsForParties: vi.fn().mockResolvedValue([]) };
    service = new ContractGroupService(
      unitOfWork,
      reader as unknown as IContractGroupReader,
      companyScope as unknown as CompanyScopeService,
      contractAccess as unknown as ContractAccessService,
      portfolio as unknown as ContractPortfolioService,
      financialTotals as unknown as FinancialTotalsService,
    );
  });

  describe('managing groups', () => {
    it('lets only a Company Administrator create a group', async () => {
      asRole(ECompanyRole.MEMBER);
      await expect(service.create(caller, { name: 'New' })).rejects.toThrow(
        ForbiddenException,
      );
      expect(context.groups.create).not.toHaveBeenCalled();
    });

    it('creates a group for the header company, recording who made it', async () => {
      await expect(
        service.create(caller, { name: 'Lagos site' }),
      ).resolves.toMatchObject({ id: 'group-1', contractCount: 0 });
      expect(context.groups.create).toHaveBeenCalledWith(
        { companyId },
        { name: 'Lagos site', description: null, createdById: 'member-1' },
      );
    });

    it('refuses a name the company already uses', async () => {
      context.groups.nameTaken.mockResolvedValue(true);
      await expect(
        service.create(caller, { name: 'lagos SITE' }),
      ).rejects.toThrow(ConflictException);
    });

    it('answers 404 for a group the company does not have', async () => {
      context.groups.findForUpdate.mockResolvedValue(null);
      await expect(
        service.update(caller, 'group-x', { name: 'X' }),
      ).rejects.toThrow(NotFoundException);
      await expect(service.remove(caller, 'group-x')).rejects.toThrow(
        NotFoundException,
      );
      expect(context.groups.delete).not.toHaveBeenCalled();
    });

    it('checks a new name against the other groups only', async () => {
      await service.update(caller, 'group-1', { name: 'Renamed' });
      expect(context.groups.nameTaken).toHaveBeenCalledWith(
        { companyId },
        'Renamed',
        'group-1',
      );
    });
  });

  describe('reading groups', () => {
    it('counts only the contracts the member may see', async () => {
      asRole(ECompanyRole.MEMBER);
      const page = await service.list(caller, query);
      expect(page.data[0].contractCount).toBe(1);
      expect(portfolio.findVisible).toHaveBeenCalledWith('user-1', companyId, [
        'c-1',
        'c-hidden',
      ]);
    });

    it('opens the overview and contracts to Company Administrators only', async () => {
      asRole(ECompanyRole.MEMBER);
      await expect(service.overview(caller, 'group-1')).rejects.toThrow(
        'Only a Company Administrator can view a group’s overview and contracts.',
      );
      await expect(service.contracts(caller, 'group-1', query)).rejects.toThrow(
        ForbiddenException,
      );
      expect(reader.find).not.toHaveBeenCalled();
      expect(financialTotals.totalsForParties).not.toHaveBeenCalled();
    });

    it('answers 404 for a group of another company', async () => {
      reader.find.mockResolvedValue(null);
      await expect(service.overview(caller, 'group-x')).rejects.toThrow(
        NotFoundException,
      );
      await expect(service.contracts(caller, 'group-x', query)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('asks finance only about parties of visible contracts', async () => {
      const overview = await service.overview(caller, 'group-1');
      expect(financialTotals.totalsForParties).toHaveBeenCalledWith(['p-1']);
      expect(overview.group.contractCount).toBe(1);
      expect(overview.statusCounts).toEqual([
        { status: EContractStatus.ACTIVE, count: 1 },
      ]);
    });

    it('shows each contract with what was paid on its side', async () => {
      financialTotals.totalsForParties.mockResolvedValue([
        {
          partyId: 'p-1',
          direction: 'issued',
          currencyCode: ECurrencyCode.NGN,
          invoicedMinor: '80',
          approvedMinor: '0',
          paidMinor: '60',
          outstandingMinor: '20',
        },
      ]);
      const page = await service.contracts(caller, 'group-1', query);
      expect(page.data).toEqual([
        expect.objectContaining({ id: 'c-1', paidMinor: '60' }),
      ]);
      expect(page.meta.totalItems).toBe(1);
    });
  });

  describe('putting a contract in a group', () => {
    it('checks contract visibility before anything else', async () => {
      contractAccess.authorizeContractOversight.mockRejectedValue(
        new NotFoundException('Contract was not found'),
      );
      await expect(service.assign(caller, 'c-1', 'group-1')).rejects.toThrow(
        NotFoundException,
      );
      expect(context.groups.findForUpdate).not.toHaveBeenCalled();
    });

    it('lets only a Company Administrator move contracts', async () => {
      contractAccess.authorizeContractOversight.mockResolvedValue({
        scope: { companyId, contractId: 'c-1' },
        isCompanyAdmin: false,
        companyUserId: 'member-2',
      });
      await expect(service.assign(caller, 'c-1', 'group-1')).rejects.toThrow(
        ForbiddenException,
      );
      await expect(service.unassign(caller, 'c-1')).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('answers 404 for a group the company does not have', async () => {
      context.groups.findForUpdate.mockResolvedValue(null);
      await expect(service.assign(caller, 'c-1', 'group-x')).rejects.toThrow(
        NotFoundException,
      );
      expect(context.members.create).not.toHaveBeenCalled();
    });

    it('adds an ungrouped contract', async () => {
      await expect(service.assign(caller, 'c-1', 'group-1')).resolves.toEqual({
        group: { id: 'group-1', name: 'Lagos site' },
      });
      expect(context.members.create).toHaveBeenCalledWith(
        { companyId },
        { groupId: 'group-1', contractId: 'c-1', addedById: 'member-1' },
      );
    });

    it('moves a contract out of its old group', async () => {
      context.members.findForUpdate.mockResolvedValue({
        id: 'm-1',
        groupId: 'group-old',
      });
      await service.assign(caller, 'c-1', 'group-1');
      expect(context.members.move).toHaveBeenCalledWith(
        { companyId },
        'm-1',
        'group-1',
        'member-1',
      );
      expect(context.members.create).not.toHaveBeenCalled();
    });

    it('changes nothing when the contract is already in that group', async () => {
      context.members.findForUpdate.mockResolvedValue({
        id: 'm-1',
        groupId: 'group-1',
      });
      await service.assign(caller, 'c-1', 'group-1');
      expect(context.members.move).not.toHaveBeenCalled();
      expect(context.members.create).not.toHaveBeenCalled();
    });
  });

  describe('the company audit trail', () => {
    it('records a new group, with who made it', async () => {
      await service.create(caller, { name: 'Lagos site' });
      expect(audited()).toEqual([
        expect.objectContaining({
          companyId,
          actorUserId: 'user-1',
          actorCompanyUserId: 'member-1',
          action: 'contract_group.created',
          entityType: 'contract_group',
          entityId: 'group-1',
          summary: 'Created contract group “Lagos site”.',
        }),
      ]);
    });

    it('records a rename with before and after, and nothing for no change', async () => {
      context.groups.update.mockResolvedValue(group());
      await service.update(caller, 'group-1', { name: 'Lagos site' });
      expect(audited()).toEqual([]);

      context.groups.update.mockResolvedValue(group({ name: 'Renamed' }));
      await service.update(caller, 'group-1', { name: 'Renamed' });
      expect(audited()).toEqual([
        expect.objectContaining({
          action: 'contract_group.updated',
          summary: 'Renamed contract group “Lagos site” to “Renamed”.',
          changes: expect.objectContaining({
            name: { from: 'Lagos site', to: 'Renamed' },
          }),
        }),
      ]);
    });

    it('records a deleted group by name, with how many contracts it held', async () => {
      await service.remove(caller, 'group-1');
      expect(audited()).toEqual([
        expect.objectContaining({
          action: 'contract_group.deleted',
          summary:
            'Deleted contract group “Lagos site”. 3 contracts ungrouped.',
          changes: { groupName: 'Lagos site', contractCount: 3 },
        }),
      ]);
    });

    it('records adding, moving and removing a contract by its reference', async () => {
      await service.assign(caller, 'c-1', 'group-1');
      expect(audited()[0]).toMatchObject({
        action: 'contract_group.contract_added',
        summary: 'Added CF-001 to contract group “Lagos site”.',
        changes: expect.objectContaining({
          contractId: 'c-1',
          contractReference: 'CF-001',
        }),
      });

      context.members.findForUpdate.mockResolvedValue({
        id: 'm-1',
        groupId: 'group-old',
      });
      context.groups.findForUpdate.mockImplementation(async (_scope, id) =>
        group(id === 'group-old' ? { id, name: 'Abuja' } : {}),
      );
      await service.assign(caller, 'c-1', 'group-1');
      expect(audited()[1]).toMatchObject({
        action: 'contract_group.contract_moved',
        summary: 'Moved CF-001 from contract group “Abuja” to “Lagos site”.',
        changes: expect.objectContaining({
          fromGroupId: 'group-old',
          fromGroupName: 'Abuja',
        }),
      });

      await service.unassign(caller, 'c-1');
      expect(audited()[2]).toMatchObject({
        action: 'contract_group.contract_removed',
        summary: 'Removed CF-001 from contract group “Abuja”.',
      });
    });

    it('records nothing when nothing changes', async () => {
      context.members.findForUpdate.mockResolvedValue({
        id: 'm-1',
        groupId: 'group-1',
      });
      await service.assign(caller, 'c-1', 'group-1');
      context.members.findForUpdate.mockResolvedValue(null);
      await service.unassign(caller, 'c-1');
      expect(audited()).toEqual([]);
      expect(context.members.delete).not.toHaveBeenCalled();
    });

    it('records nothing when the change is refused', async () => {
      asRole(ECompanyRole.MEMBER);
      await expect(service.create(caller, { name: 'X' })).rejects.toThrow(
        ForbiddenException,
      );
      context.groups.nameTaken.mockResolvedValue(true);
      asRole(ECompanyRole.COMPANY_ADMIN);
      await expect(service.create(caller, { name: 'X' })).rejects.toThrow(
        ConflictException,
      );
      expect(audited()).toEqual([]);
    });
  });
});
