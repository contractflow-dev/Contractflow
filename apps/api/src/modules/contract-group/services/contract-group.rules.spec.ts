import {
  ECurrencyCode,
  EContractStatus,
  EPartyType,
} from '@contractflow/contracts-schema';
import { describe, expect, it } from 'vitest';
import type { IPortfolioContractRecord } from '../../contract/services/contract-portfolio.service';
import type { IPartyFinancialTotals } from '../../financial/services/financial-totals.service';
import { groupTotals, paidByParty, statusCounts } from './contract-group.rules';

const contract = (
  overrides: Partial<IPortfolioContractRecord>,
): IPortfolioContractRecord => ({
  id: 'c-1',
  referenceNumber: 'C-001',
  title: 'Contract',
  status: EContractStatus.ACTIVE,
  currencyCode: ECurrencyCode.NGN,
  currentValueMinor: '1000',
  partyId: 'p-1',
  partyType: EPartyType.AWARDED,
  ...overrides,
});

const invoiceTotals = (
  overrides: Partial<IPartyFinancialTotals>,
): IPartyFinancialTotals => ({
  partyId: 'p-1',
  direction: 'issued',
  currencyCode: ECurrencyCode.NGN,
  invoicedMinor: '0',
  approvedMinor: '0',
  paidMinor: '0',
  outstandingMinor: '0',
  ...overrides,
});

describe('contract group rules', () => {
  describe('groupTotals', () => {
    it('keeps amounts paid out and amounts received apart', () => {
      const totals = groupTotals(
        [
          contract({
            id: 'c-1',
            partyId: 'p-1',
            partyType: EPartyType.AWARDED,
          }),
          contract({
            id: 'c-2',
            partyId: 'p-2',
            partyType: EPartyType.AWARDING,
            currentValueMinor: '400',
          }),
        ],
        [
          invoiceTotals({
            partyId: 'p-1',
            direction: 'issued',
            invoicedMinor: '600',
            approvedMinor: '50',
            paidMinor: '300',
            outstandingMinor: '250',
          }),
          invoiceTotals({
            partyId: 'p-2',
            direction: 'billed',
            invoicedMinor: '200',
            paidMinor: '200',
          }),
        ],
      );

      expect(totals).toEqual([
        {
          currencyCode: ECurrencyCode.NGN,
          awarded: {
            contractCount: 1,
            contractValueMinor: '1000',
            invoicedMinor: '600',
            approvedMinor: '50',
            paidMinor: '300',
            outstandingMinor: '250',
          },
          awarding: {
            contractCount: 1,
            contractValueMinor: '400',
            invoicedMinor: '200',
            approvedMinor: '0',
            paidMinor: '200',
            outstandingMinor: '0',
          },
        },
      ]);
    });

    it('never adds different currencies together', () => {
      const totals = groupTotals(
        [
          contract({
            id: 'c-1',
            partyId: 'p-1',
            currencyCode: ECurrencyCode.USD,
          }),
          contract({
            id: 'c-2',
            partyId: 'p-2',
            currencyCode: ECurrencyCode.NGN,
          }),
        ],
        [],
      );

      expect(totals.map(({ currencyCode }) => currencyCode)).toEqual([
        ECurrencyCode.NGN,
        ECurrencyCode.USD,
      ]);
      expect(
        totals.every(({ awarded }) => awarded.contractValueMinor === '1000'),
      ).toBe(true);
    });

    it('sums amounts beyond Number precision exactly', () => {
      const [row] = groupTotals(
        [
          contract({
            id: 'c-1',
            partyId: 'p-1',
            currentValueMinor: '9007199254740993',
          }),
          contract({
            id: 'c-2',
            partyId: 'p-2',
            currentValueMinor: '9007199254740993',
          }),
        ],
        [],
      );

      expect(row.awarded.contractValueMinor).toBe('18014398509481986');
    });

    it('is empty for a group with nothing visible', () => {
      expect(groupTotals([], [])).toEqual([]);
    });
  });

  describe('statusCounts', () => {
    it('counts in lifecycle order and leaves out empty statuses', () => {
      expect(
        statusCounts([
          contract({ status: EContractStatus.COMPLETED }),
          contract({ status: EContractStatus.ACTIVE }),
          contract({ status: EContractStatus.ACTIVE }),
        ]),
      ).toEqual([
        { status: EContractStatus.ACTIVE, count: 2 },
        { status: EContractStatus.COMPLETED, count: 1 },
      ]);
    });
  });

  describe('paidByParty', () => {
    it('takes the paid total of the direction matching the company side', () => {
      const paid = paidByParty(
        [
          contract({ partyId: 'p-1', partyType: EPartyType.AWARDED }),
          contract({
            id: 'c-2',
            partyId: 'p-2',
            partyType: EPartyType.AWARDING,
          }),
        ],
        [
          invoiceTotals({
            partyId: 'p-1',
            direction: 'issued',
            paidMinor: '70',
          }),
          invoiceTotals({
            partyId: 'p-2',
            direction: 'billed',
            paidMinor: '30',
          }),
          // The other direction or currency is not this contract's totals.
          invoiceTotals({
            partyId: 'p-1',
            direction: 'billed',
            paidMinor: '999',
          }),
          invoiceTotals({
            partyId: 'p-2',
            direction: 'billed',
            currencyCode: ECurrencyCode.USD,
            paidMinor: '999',
          }),
        ],
      );

      expect(paid.get('p-1')).toBe(70n);
      expect(paid.get('p-2')).toBe(30n);
    });
  });
});
