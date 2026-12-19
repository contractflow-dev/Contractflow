import { ForbiddenException } from '@nestjs/common';
import { ECompanyRole, EStatus } from '@contractflow/contracts-schema';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContractPortfolioService } from '../../contract/services/contract-portfolio.service';
import type { CompanyScopeService } from '../../identity/services/company/company-scope.service';
import type { ICompanyProgressReader } from '../interface/company-progress-persistence.interface';
import { CompanyProgressService } from './company-progress.service';

describe('CompanyProgressService', () => {
  const companyScope = { contextForUser: vi.fn() };
  const portfolio = { findActive: vi.fn() };
  const reader = { stagesOf: vi.fn() };
  const service = new CompanyProgressService(
    companyScope as unknown as CompanyScopeService,
    portfolio as unknown as ContractPortfolioService,
    reader as unknown as ICompanyProgressReader,
  );

  const contract = (id: string) => ({
    id,
    referenceNumber: id,
    title: `Contract ${id}`,
    endDate: '2026-12-31',
  });
  /** Half its planned time has passed on the test's day, 2026-04-11. */
  const stage = (
    contractId: string,
    approvedBps: number,
    changes: Record<string, unknown> = {},
  ) => ({
    contractId,
    weightBps: 5000,
    status: EStatus.IN_PROGRESS,
    isApplicable: true,
    plannedStartDate: '2026-04-01',
    plannedEndDate: '2026-04-21',
    approvedBps,
    ...changes,
  });

  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({ now: new Date('2026-04-11T12:00:00.000Z') });
    companyScope.contextForUser.mockResolvedValue({
      membership: { companyRole: ECompanyRole.COMPANY_ADMIN },
    });
    reader.stagesOf.mockResolvedValue([]);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('refuses anyone but a Company Administrator before reading contracts', async () => {
    companyScope.contextForUser.mockResolvedValue({
      membership: { companyRole: ECompanyRole.MEMBER },
    });
    await expect(service.getProgress('u1', 'co1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(portfolio.findActive).not.toHaveBeenCalled();
    expect(reader.stagesOf).not.toHaveBeenCalled();
  });

  it('puts the furthest behind first and those without stages last', async () => {
    portfolio.findActive.mockResolvedValue(
      ['none', 'ahead', 'late', 'edge'].map(contract),
    );
    reader.stagesOf.mockResolvedValue([
      stage('ahead', 6000),
      stage('late', 1000),
      stage('edge', 4000),
    ]);

    const result = await service.getProgress('u1', 'co1');

    expect(reader.stagesOf).toHaveBeenCalledWith([
      'none',
      'ahead',
      'late',
      'edge',
    ]);
    expect(
      result.contracts.map(({ id, progressBps, expectedBps, isBehind }) => [
        id,
        progressBps,
        expectedBps,
        isBehind,
      ]),
    ).toEqual([
      ['late', 1000, 5000, true],
      // Exactly 10 points behind is still on track.
      ['edge', 4000, 5000, false],
      ['ahead', 6000, 5000, false],
      ['none', null, null, false],
    ]);
  });

  it('counts the stages that apply, and weighs each against its own dates', async () => {
    portfolio.findActive.mockResolvedValue([contract('c1')]);
    reader.stagesOf.mockResolvedValue([
      stage('c1', 0, {
        status: EStatus.COMPLETED,
        plannedStartDate: '2026-01-01',
        plannedEndDate: '2026-03-01',
      }),
      stage('c1', 2000),
      stage('c1', 0, { status: EStatus.CANCELLED }),
      stage('c1', 0, { isApplicable: false }),
    ]);
    const { contracts } = await service.getProgress('u1', 'co1');
    expect(contracts[0]).toMatchObject({
      stageCount: 2,
      completedStageCount: 1,
      // Half at 100% and half at 20%; expected, half at 100% and half at 50%.
      progressBps: 6000,
      expectedBps: 7500,
      isBehind: true,
    });
  });

  it('gives no percentages while the stages have no weight', async () => {
    portfolio.findActive.mockResolvedValue([contract('c1')]);
    reader.stagesOf.mockResolvedValue([stage('c1', 0, { weightBps: 0 })]);
    const { contracts } = await service.getProgress('u1', 'co1');
    expect(contracts[0]).toMatchObject({
      stageCount: 1,
      progressBps: null,
      expectedBps: null,
      isBehind: false,
    });
  });

  it('returns the first five and says how many there are', async () => {
    portfolio.findActive.mockResolvedValue(
      Array.from({ length: 7 }, (_, index) => contract(`c${index}`)),
    );
    const result = await service.getProgress('u1', 'co1');
    expect(result.contracts).toHaveLength(5);
    expect(result.totalCount).toBe(7);
  });
});
