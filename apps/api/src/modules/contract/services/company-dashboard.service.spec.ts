import { ForbiddenException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import {
  ECompanyRole,
  ECompanyUserStatus,
  EContractStatus,
} from '@contractflow/contracts-schema';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type {
  CompanyAdminOverview,
  CompanyService,
} from '../../identity/services/company/company.service';
import type { ICompanyDashboardReader } from '../interfaces/company-dashboard-persistence.interface';
import { CompanyDashboardService } from './company-dashboard.service';

const companyId = '01JCOMPANY00000000000000000';

const overview = {
  company: { id: companyId, name: 'ContractFlow Test Ltd' },
  membership: {
    id: 'membership-id',
    companyId,
    companyRole: ECompanyRole.COMPANY_ADMIN,
    status: ECompanyUserStatus.ACTIVE,
    canManageCompany: true,
  },
  activeMembershipCount: 3,
  pendingInvitationCount: 2,
} as unknown as CompanyAdminOverview;

describe('CompanyDashboardService', () => {
  let service: CompanyDashboardService;
  let companies: { getAdminOverview: Mock };
  let contractPartyRepository: Record<string, Mock>;
  let configService: { get: Mock };

  beforeEach(() => {
    companies = { getAdminOverview: vi.fn().mockResolvedValue(overview) };
    contractPartyRepository = {
      countCompanyContracts: vi.fn().mockResolvedValue(0),
      countExpiringCompanyContracts: vi.fn().mockResolvedValue(1),
      findExpiringCompanyContracts: vi.fn().mockResolvedValue([]),
      findRecentlyUpdatedCompanyContracts: vi.fn().mockResolvedValue([]),
      getCompanyPortfolioCounts: vi.fn().mockResolvedValue({
        stalledContractCount: 2,
        nonCompliantContractorCount: 1,
        complianceAttentionCount: 3,
        overduePaymentCount: 4,
        invoicesDueSoonCount: 5,
        openIncidentCount: 6,
        contractsNeedingAttentionCount: 7,
      }),
    };
    configService = { get: vi.fn().mockReturnValue(30) };
    service = new CompanyDashboardService(
      configService as unknown as ConfigService,
      companies as unknown as CompanyService,
      contractPartyRepository as unknown as ICompanyDashboardReader,
    );
  });

  it('reads no contract figure when identity refuses the caller', async () => {
    companies.getAdminOverview.mockRejectedValue(
      new ForbiddenException(
        'Only company administrators can access dashboard data.',
      ),
    );

    await expect(
      service.getDashboard('user-id', companyId),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(companies.getAdminOverview).toHaveBeenCalledWith(
      'user-id',
      companyId,
    );
    for (const query of Object.values(contractPartyRepository)) {
      expect(query).not.toHaveBeenCalled();
    }
  });

  it('combines identity’s overview with the contract portfolio', async () => {
    contractPartyRepository.countCompanyContracts
      .mockResolvedValueOnce(7)
      .mockResolvedValueOnce(4);
    contractPartyRepository.findExpiringCompanyContracts.mockResolvedValueOnce([
      {
        id: 'contract-expiring',
        referenceNumber: 'CTR-EXP-1',
        title: 'Expiring contract',
        status: EContractStatus.ACTIVE,
        endDate: '2026-11-01',
        updatedAt: '2026-10-20T09:00:00.000Z',
      },
    ]);
    contractPartyRepository.findRecentlyUpdatedCompanyContracts.mockResolvedValueOnce(
      [
        {
          id: 'contract-recent',
          referenceNumber: 'CTR-RECENT-1',
          title: 'Recently updated contract',
          status: EContractStatus.DRAFT,
          endDate: null,
          updatedAt: new Date('2026-10-21T09:00:00.000Z'),
        },
      ],
    );

    await expect(
      service.getDashboard('admin-user', companyId),
    ).resolves.toMatchObject({
      company: { id: companyId },
      membership: { canManageCompany: true },
      summary: {
        activeMembershipCount: 3,
        pendingInvitationCount: 2,
        totalContractCount: 7,
        activeContractCount: 4,
        expiringContractCount: 1,
      },
      expiryWindowDays: 30,
      portfolioHealth: {
        stalledAfterDays: 14,
        stalledContractCount: 2,
        nonCompliantContractorCount: 1,
        overduePaymentCount: 4,
      },
      departments: {
        complianceAttentionCount: 3,
        contractsNeedingAttentionCount: 7,
        openIncidentCount: 6,
        invoicesDueSoonCount: 5,
        dueWindowDays: 30,
      },
      expiringContracts: [
        {
          id: 'contract-expiring',
          referenceNumber: 'CTR-EXP-1',
          endDate: '2026-11-01',
        },
      ],
      recentlyUpdatedContracts: [
        {
          id: 'contract-recent',
          referenceNumber: 'CTR-RECENT-1',
          endDate: null,
          updatedAt: '2026-10-21T09:00:00.000Z',
        },
      ],
    });
    // Portfolio figures are asked for the header company only, with dated
    // windows: stalled after 14 days, due within 30.
    const [portfolioCompany, window] =
      contractPartyRepository.getCompanyPortfolioCounts.mock.calls[0];
    expect(portfolioCompany).toBe(companyId);
    expect(Date.now() - window.stalledBefore.getTime()).toBeGreaterThanOrEqual(
      14 * 86400000 - 1000,
    );
    expect(window.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(
      (Date.parse(window.dueLimit) - Date.parse(window.today)) / 86400000,
    ).toBe(30);
    expect(
      contractPartyRepository.countCompanyContracts,
    ).toHaveBeenNthCalledWith(1, companyId);
    expect(
      contractPartyRepository.countCompanyContracts,
    ).toHaveBeenNthCalledWith(2, companyId, EContractStatus.ACTIVE);
    expect(
      contractPartyRepository.findExpiringCompanyContracts,
    ).toHaveBeenCalledWith(
      companyId,
      expect.any(String),
      expect.any(String),
      5,
    );
    expect(
      contractPartyRepository.findRecentlyUpdatedCompanyContracts,
    ).toHaveBeenCalledWith(companyId, expect.any(Date), 5);
  });

  it('returns empty contract lists when the company has no matching contracts', async () => {
    contractPartyRepository.countExpiringCompanyContracts.mockResolvedValue(0);

    const result = await service.getDashboard('admin-user', companyId);

    expect(result.summary.totalContractCount).toBe(0);
    expect(result.summary.activeContractCount).toBe(0);
    expect(result.summary.expiringContractCount).toBe(0);
    expect(result.expiringContracts).toEqual([]);
    expect(result.recentlyUpdatedContracts).toEqual([]);
  });

  it('uses the configured contract expiry window in the response and filter', async () => {
    configService.get.mockReturnValue(45);

    const result = await service.getDashboard('admin-user', companyId);
    const [, today, expiryLimit] =
      contractPartyRepository.countExpiringCompanyContracts.mock.calls[0];

    expect(result.expiryWindowDays).toBe(45);
    expect(configService.get).toHaveBeenCalledWith(
      'COMPANY_DASHBOARD_EXPIRY_WINDOW_DAYS',
      30,
    );
    expect(
      (Date.parse(`${expiryLimit}T00:00:00Z`) -
        Date.parse(`${today}T00:00:00Z`)) /
        86400000,
    ).toBe(45);
  });
});
