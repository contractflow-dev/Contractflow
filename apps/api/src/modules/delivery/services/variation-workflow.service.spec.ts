import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  EClientContractRole,
  ECompanyRole,
  EContractStatus,
  EContractVariationCategory,
  EContractVariationStatus,
  EContractorContractRole,
  EDocumentCategory,
  EDocumentVisibility,
  EPartyType,
  EVariationDecision,
  EVariationHistoryAction,
  type CreateContractVariationRequest,
} from '@contractflow/contracts-schema';
import type {
  IVariationWorkflowContext,
  IVariationWorkflowReader,
} from '../interface/variation-workflow-persistence.interface';
import { VariationWorkflowService } from './variation-workflow.service';

// --- An in-memory contract behind the variation ports --------------------------

const CONTRACT = '01J0000000000000000000CTR1';
const CLIENT = 'company-client';
const CONTRACTOR = 'company-contractor';

interface Member {
  id: string;
  userId: string;
  companyId: string;
  companyRole: ECompanyRole;
  roles: string[];
}

const MEMBERS: Member[] = [
  {
    id: 'm-lead',
    userId: 'u-lead',
    companyId: CONTRACTOR,
    companyRole: ECompanyRole.MEMBER,
    roles: [EContractorContractRole.CONTRACTOR_PROJECT_LEAD],
  },
  {
    id: 'm-kadmin',
    userId: 'u-kadmin',
    companyId: CONTRACTOR,
    companyRole: ECompanyRole.COMPANY_ADMIN,
    roles: [],
  },
  {
    id: 'm-pm',
    userId: 'u-pm',
    companyId: CLIENT,
    companyRole: ECompanyRole.MEMBER,
    roles: [EClientContractRole.CLIENT_PROJECT_MANAGER],
  },
  {
    id: 'm-admin',
    userId: 'u-admin',
    companyId: CLIENT,
    companyRole: ECompanyRole.COMPANY_ADMIN,
    roles: [],
  },
  // A Company Administrator who is also the Client Project Manager.
  {
    id: 'm-pmadmin',
    userId: 'u-pmadmin',
    companyId: CLIENT,
    companyRole: ECompanyRole.COMPANY_ADMIN,
    roles: [EClientContractRole.CLIENT_PROJECT_MANAGER],
  },
  {
    id: 'm-engineer',
    userId: 'u-engineer',
    companyId: CLIENT,
    companyRole: ECompanyRole.MEMBER,
    roles: [EClientContractRole.CLIENT_SITE_ENGINEER],
  },
];
const PARTIES = [
  { id: 'party-client', companyId: CLIENT, partyType: EPartyType.AWARDING },
  {
    id: 'party-contractor',
    companyId: CONTRACTOR,
    partyType: EPartyType.AWARDED,
  },
];
const PROJECT_ROLES = [
  EContractorContractRole.CONTRACTOR_PROJECT_LEAD,
  EContractorContractRole.CONTRACTOR_SITE_SUPERVISOR,
  EClientContractRole.CLIENT_PROJECT_MANAGER,
  EClientContractRole.CLIENT_SITE_ENGINEER,
] as string[];

type Row = Record<string, any>;

function createWorld() {
  let state = {
    contract: {
      id: CONTRACT,
      status: EContractStatus.ACTIVE,
      currencyCode: 'NGN',
      originalValueMinor: '45000000000',
      currentValueMinor: '45000000000',
      endDate: '2027-11-30',
      revisedEndDate: null as string | null,
      parentContractId: null,
    } as Row,
    variations: [] as Row[],
    impacts: [] as Row[],
    evidence: [] as Row[],
    approvals: [] as Row[],
    history: [] as Row[],
    activity: [] as Row[],
  };
  const stages = [
    { id: '01J000000000000000000STG01' },
    { id: '01J000000000000000000STG02' },
  ];
  const milestones = [{ id: '01J000000000000000000MIL01' }];
  const documents = [
    {
      documentId: '01J000000000000000000DOC01',
      ownerCompanyId: CONTRACTOR,
      category: EDocumentCategory.REPORT,
      visibility: EDocumentVisibility.PUBLIC,
      title: 'Survey',
      currentVersionId: '01J000000000000000000VER01',
    },
    {
      documentId: '01J000000000000000000DOC02',
      ownerCompanyId: CONTRACTOR,
      category: EDocumentCategory.REPORT,
      visibility: EDocumentVisibility.PRIVATE,
      title: 'Internal',
      currentVersionId: '01J000000000000000000VER02',
    },
  ];
  let seq = 0;
  const newId = () => `01J0000000000000000VAR${String(++seq).padStart(4, '0')}`;
  const clone = <T>(value: T): T => structuredClone(value);
  const final = [
    EContractVariationStatus.APPROVED,
    EContractVariationStatus.REJECTED,
    EContractVariationStatus.WITHDRAWN,
  ] as string[];
  const memberIn = (companyId: string, userId: string) =>
    MEMBERS.find((m) => m.companyId === companyId && m.userId === userId) ??
    null;
  const partyOf = (companyId: string) =>
    PARTIES.find((p) => p.companyId === companyId) ?? null;
  const asEntity = (row: Row) => ({
    ...clone(row),
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  });

  const context: IVariationWorkflowContext = {
    memberships: {
      findActiveForUpdate: async (scope, userId) =>
        clone(memberIn(scope.companyId, userId)) as never,
      userIdOf: async (id) => MEMBERS.find((m) => m.id === id)?.userId ?? null,
    },
    parties: {
      findOwnForShare: async (scope) =>
        clone(partyOf(scope.companyId)) as never,
    },
    roleAssignments: {
      hasActiveRoleForShare: async (_scope, memberId, _party, role) =>
        Boolean(MEMBERS.find((m) => m.id === memberId)?.roles.includes(role)),
    },
    contracts: {
      findActiveForLock: async (_scope, memberId, _mode, oversight) => {
        const member = MEMBERS.find((m) => m.id === memberId);
        const sees =
          member &&
          (member.roles.length > 0 ||
            (oversight && member.companyRole === ECompanyRole.COMPANY_ADMIN));
        return sees ? (clone(state.contract) as never) : null;
      },
      updateVariedTerms: async (_scope, changes) => {
        Object.assign(state.contract, changes);
      },
    },
    variations: {
      findForUpdate: async (_scope, id) => {
        const row = state.variations.find((v) => v.id === id);
        return row ? (asEntity(row) as never) : null;
      },
      nextSequence: async () => state.variations.length + 1,
      append: async (_scope, data) => {
        const row = {
          ...data,
          id: newId(),
          contractId: CONTRACT,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        state.variations.push(row);
        return asEntity(row) as never;
      },
      update: async (_scope, id, changes) => {
        const row = state.variations.find((v) => v.id === id)!;
        // As the database trigger: a final variation can't change.
        if (final.includes(row.status))
          throw new Error(
            'An approved, rejected or withdrawn variation can’t change.',
          );
        Object.assign(row, clone(changes), {
          updatedAt: new Date().toISOString(),
        });
        return asEntity(row) as never;
      },
      listApproved: async () =>
        state.variations
          .filter((v) => v.status === EContractVariationStatus.APPROVED)
          .map(asEntity) as never,
      listOpen: async () =>
        state.variations
          .filter(
            (v) =>
              v.status !== EContractVariationStatus.DRAFT &&
              !final.includes(v.status),
          )
          .map(asEntity) as never,
      findApproved: async (_scope, id) => {
        const row = state.variations.find(
          (v) => v.id === id && v.status === EContractVariationStatus.APPROVED,
        );
        return row ? (asEntity(row) as never) : null;
      },
    },
    stages: {
      findByIds: async (_s, ids) =>
        stages.filter((s) => ids.includes(s.id)) as never,
    },
    milestones: {
      findByIds: async (_s, ids) =>
        milestones.filter((m) => ids.includes(m.id)) as never,
    },
    impacts: {
      replace: async (_s, variationId, stageIds, milestoneIds) => {
        state.impacts = state.impacts.filter(
          (i) => i.variationId !== variationId,
        );
        for (const id of stageIds)
          state.impacts.push({
            variationId,
            contractStageId: id,
            milestoneId: null,
          });
        for (const id of milestoneIds)
          state.impacts.push({
            variationId,
            contractStageId: null,
            milestoneId: id,
          });
      },
      listForVariation: async (_s, id) =>
        clone(state.impacts.filter((i) => i.variationId === id)) as never,
    },
    evidence: {
      replace: async (_s, variationId, rows) => {
        state.evidence = state.evidence.filter(
          (e) => e.variationId !== variationId,
        );
        rows.forEach((row, i) =>
          state.evidence.push({
            ...row,
            id: `01J0000000000000000EVD${String(i + 1).padStart(4, '0')}`,
            variationId,
            position: i + 1,
          }),
        );
      },
      countForVariation: async (_s, id) =>
        state.evidence.filter((e) => e.variationId === id).length,
      listForVariation: async (_s, id) =>
        clone(state.evidence.filter((e) => e.variationId === id)) as never,
    },
    documents: {
      findEvidenceCandidates: async (scope, ids) =>
        documents.filter(
          (d) =>
            ids.includes(d.documentId) &&
            (d.visibility === EDocumentVisibility.PUBLIC ||
              d.ownerCompanyId === scope.companyId),
        ),
    },
    approvals: {
      append: async (_s, data) => {
        if (
          state.approvals.some(
            (a) => a.variationId === data.variationId && a.step === data.step,
          )
        ) {
          throw new Error(
            'duplicate key value violates unique constraint "uq_contract_variation_approval_step"',
          );
        }
        const row = { ...clone(data), id: newId() };
        state.approvals.push(row);
        return row as never;
      },
      listForVariation: async (_s, id) =>
        clone(state.approvals.filter((a) => a.variationId === id)) as never,
    },
    history: {
      append: async (_s, data) => {
        state.history.push({ ...clone(data), id: newId() });
      },
    },
    activity: {
      record: async (_s, entry) => {
        state.activity.push(clone(entry));
      },
    },
  };

  const reader: IVariationWorkflowReader = {
    ownPartyId: async (scope) => partyOf(scope.companyId)?.id ?? null,
    listVariations: async (_scope, visibility, filters, page) => {
      const rows = state.variations
        .filter(
          (v) =>
            v.status !== EContractVariationStatus.DRAFT ||
            v.raisedByPartyId === visibility.viewerPartyId,
        )
        .filter(
          (v) =>
            !visibility.secondApprovalOnly || v.requiresSecondApproval === true,
        )
        .filter((v) => !filters.status || v.status === filters.status);
      return {
        items: rows
          .slice(page.skip, page.skip + page.take)
          .map(asEntity) as never,
        total: rows.length,
      };
    },
    findVariation: async (_scope, visibility, id) => {
      const row = state.variations.find((v) => v.id === id);
      if (!row) return null;
      if (
        row.status === EContractVariationStatus.DRAFT &&
        row.raisedByPartyId !== visibility.viewerPartyId
      )
        return null;
      if (visibility.secondApprovalOnly && row.requiresSecondApproval !== true)
        return null;
      return asEntity(row) as never;
    },
    impacts: async (_s, ids) =>
      clone(state.impacts.filter((i) => ids.includes(i.variationId))) as never,
    evidence: async (_s, id) =>
      state.evidence
        .filter((e) => e.variationId === id)
        .map((e) => ({
          ...e,
          title: 'Survey',
          fileName: 'survey.pdf',
          versionNumber: 1,
        })) as never,
    approvals: async (_s, id) =>
      clone(state.approvals.filter((a) => a.variationId === id)) as never,
    history: async (_s, id) =>
      clone(state.history.filter((h) => h.variationId === id)) as never,
    openVariations: (scope) => context.variations.listOpen(scope as never),
    approvedVariations: (scope) =>
      context.variations.listApproved(scope as never),
    findByIds: async (_s, ids) =>
      state.variations.filter((v) => ids.includes(v.id)).map(asEntity) as never,
    contractTerms: async () =>
      ({
        currencyCode: state.contract.currencyCode,
        originalValueMinor: state.contract.originalValueMinor,
        currentValueMinor: state.contract.currentValueMinor,
        endDate: state.contract.endDate,
        revisedEndDate: state.contract.revisedEndDate,
      }) as never,
  };

  // A transaction: everything or nothing.
  const unitOfWork = {
    execute: async <T>(
      operation: (c: IVariationWorkflowContext) => Promise<T>,
    ) => {
      const before = clone(state);
      try {
        return await operation(context);
      } catch (error) {
        state = before;
        throw error;
      }
    },
  };

  const access = {
    authorize: async (
      userId: string,
      companyId: string,
      contractId: string,
      workspace: string,
    ) => {
      const member = memberIn(companyId, userId);
      if (!member) throw new NotFoundException('Contract was not found');
      if (
        workspace === 'project' &&
        !member.roles.some((r) => PROJECT_ROLES.includes(r))
      ) {
        throw new ForbiddenException('Project workspace access is required');
      }
      return { contractId, companyId };
    },
    authorizeContractOversight: async (
      userId: string,
      companyId: string,
      contractId: string,
    ) => {
      const member = memberIn(companyId, userId);
      if (
        !member ||
        (member.roles.length === 0 &&
          member.companyRole !== ECompanyRole.COMPANY_ADMIN)
      ) {
        throw new NotFoundException('Contract was not found');
      }
      return {
        scope: { contractId, companyId },
        party: partyOf(companyId),
        isCompanyAdmin: member.companyRole === ECompanyRole.COMPANY_ADMIN,
      };
    },
  };

  const service = new VariationWorkflowService(
    access as never,
    unitOfWork as never,
    reader,
  );
  return {
    service,
    get state() {
      return state;
    },
    setContract: (changes: Row) => Object.assign(state.contract, changes),
  };
}

const as = (userId: string) => ({
  userId,
  companyId: MEMBERS.find((m) => m.userId === userId)!.companyId,
  contractId: CONTRACT,
});
const LEAD = as('u-lead');
const PM = as('u-pm');
const ADMIN = as('u-admin');

const draft = (
  overrides: Partial<CreateContractVariationRequest> = {},
): CreateContractVariationRequest => ({
  title: 'Additional drainage',
  description: 'Add a drainage run along the access road.',
  justification: 'Ground survey found standing water.',
  category: EContractVariationCategory.COMBINED,
  amountDeltaMinor: '3000000000', // ₦30,000,000: 6.7% of ₦450,000,000
  timeAdjustmentDays: 30,
  affectedStageIds: ['01J000000000000000000STG01'],
  evidence: [{ documentId: '01J000000000000000000DOC01' }],
  ...overrides,
});

describe('VariationWorkflowService', () => {
  let world: ReturnType<typeof createWorld>;
  beforeEach(() => {
    world = createWorld();
  });

  async function submitted(
    overrides: Partial<CreateContractVariationRequest> = {},
  ) {
    const created = await world.service.create(LEAD, draft(overrides));
    return world.service.submit(LEAD, created.id);
  }

  describe('the contractor', () => {
    it('drafts a variation with a reference, snapshots and named stages', async () => {
      const variation = await world.service.create(LEAD, draft());
      expect(variation).toMatchObject({
        referenceNumber: 'VAR-001',
        status: EContractVariationStatus.DRAFT,
        originalValueMinor: '45000000000',
        originalEndDate: '2027-11-30',
        currencyCode: 'NGN',
        affectedStageIds: ['01J000000000000000000STG01'],
        requiresSecondApproval: null,
      });
      expect(variation.evidence).toHaveLength(1);
      expect(world.state.history.map((h) => h.action)).toEqual([
        EVariationHistoryAction.CREATED,
      ]);
      expect(world.state.activity.map((a) => a.action)).toEqual([
        'variation.created',
      ]);
    });

    it('hides a draft from the client', async () => {
      const variation = await world.service.create(LEAD, draft());
      await expect(world.service.get(PM, variation.id)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(
        (await world.service.list(PM, { page: 1, limit: 20 })).data,
      ).toEqual([]);
    });

    it('submits, recording the threshold and the submitted content', async () => {
      const variation = await submitted();
      expect(variation.status).toBe(EContractVariationStatus.SUBMITTED);
      expect(variation.requiresSecondApproval).toBe(false);
      expect(variation.threshold).toMatchObject({
        thresholdMinor: '4500000000',
        cumulativeExposureMinor: '3000000000',
      });
      const entry = world.state.history.find(
        (h) => h.action === EVariationHistoryAction.SUBMITTED,
      )!;
      expect(entry).toMatchObject({
        actorCompanyUserId: 'm-lead',
        actorCompanyId: CONTRACTOR,
        actorRole: EContractorContractRole.CONTRACTOR_PROJECT_LEAD,
      });
      expect(entry.after.title).toBe('Additional drainage');
    });

    it('refuses to submit without a supporting document', async () => {
      const variation = await world.service.create(
        LEAD,
        draft({ evidence: [] }),
      );
      await expect(world.service.submit(LEAD, variation.id)).rejects.toThrow(
        /supporting document/,
      );
    });

    it('refuses a document shared with its own company only', async () => {
      await expect(
        world.service.create(
          LEAD,
          draft({ evidence: [{ documentId: '01J000000000000000000DOC02' }] }),
        ),
      ).rejects.toThrow(/share it with all parties/);
    });

    it('refuses a category that doesn’t match the amount and days', async () => {
      await expect(
        world.service.create(
          LEAD,
          draft({ category: EContractVariationCategory.SCOPE }),
        ),
      ).rejects.toThrow(/scope variation/);
    });

    it('refuses a stage of another contract', async () => {
      await expect(
        world.service.create(
          LEAD,
          draft({ affectedStageIds: ['01J000000000000000000STG99'] }),
        ),
      ).rejects.toThrow(/stages of this contract/);
    });

    it('withdraws before final approval, with a reason', async () => {
      const variation = await submitted();
      await expect(
        world.service.withdraw(LEAD, variation.id, ' '),
      ).rejects.toThrow(/reason/);
      const withdrawn = await world.service.withdraw(
        LEAD,
        variation.id,
        'Client agreed to do it themselves.',
      );
      expect(withdrawn).toMatchObject({
        status: EContractVariationStatus.WITHDRAWN,
        decisionReason: 'Client agreed to do it themselves.',
      });
      expect(world.state.contract.currentValueMinor).toBe('45000000000');
    });

    it('can’t approve a variation', async () => {
      const variation = await submitted();
      await expect(
        world.service.decide(LEAD, variation.id, {
          decision: EVariationDecision.APPROVED,
          reason: 'Fine',
        }),
      ).rejects.toThrow(/Only the Client Project Manager can/);
    });
  });

  describe('more information', () => {
    it('asks, lets the contractor change and answer, and resubmits', async () => {
      const variation = await submitted();
      const asked = await world.service.requestInformation(
        PM,
        variation.id,
        'Send the drainage drawings.',
      );
      expect(asked.status).toBe(
        EContractVariationStatus.MORE_INFORMATION_REQUIRED,
      );

      const changed = await world.service.update(LEAD, variation.id, {
        amountDeltaMinor: '2500000000',
      });
      expect(changed.amountDeltaMinor).toBe('2500000000');
      await expect(
        world.service.resubmit(LEAD, variation.id, ''),
      ).rejects.toThrow(/reason/);
      const resubmitted = await world.service.resubmit(
        LEAD,
        variation.id,
        'Drawings attached.',
      );
      expect(resubmitted.status).toBe(EContractVariationStatus.RESUBMITTED);
      expect(world.state.history.map((h) => h.action)).toEqual([
        EVariationHistoryAction.CREATED,
        EVariationHistoryAction.SUBMITTED,
        EVariationHistoryAction.INFORMATION_REQUESTED,
        EVariationHistoryAction.UPDATED,
        EVariationHistoryAction.RESUBMITTED,
      ]);
      // The update kept the earlier value on record.
      const update = world.state.history.find(
        (h) => h.action === EVariationHistoryAction.UPDATED,
      )!;
      expect(update.before).toEqual({ amountDeltaMinor: '3000000000' });
      expect(update.after).toEqual({ amountDeltaMinor: '2500000000' });
    });

    it('can’t be changed while the client reviews it', async () => {
      const variation = await submitted();
      await world.service.startReview(PM, variation.id);
      await expect(
        world.service.update(LEAD, variation.id, { title: 'New' }),
      ).rejects.toThrow(/while the client reviews it/);
    });
  });

  describe('the Client Project Manager', () => {
    it('approves below the threshold: value and end date follow', async () => {
      const variation = await submitted();
      await world.service.startReview(PM, variation.id);
      const approved = await world.service.decide(PM, variation.id, {
        decision: EVariationDecision.APPROVED,
        reason: 'Needed for drainage.',
      });
      expect(approved.status).toBe(EContractVariationStatus.APPROVED);
      expect(world.state.contract).toMatchObject({
        originalValueMinor: '45000000000',
        currentValueMinor: '48000000000',
        endDate: '2027-11-30',
        revisedEndDate: '2027-12-30',
      });
      const actions = world.state.history.map((h) => h.action);
      expect(actions).toContain(
        EVariationHistoryAction.CONTRACT_VALUE_ADJUSTED,
      );
      expect(actions).toContain(EVariationHistoryAction.END_DATE_REVISED);
      const value = world.state.history.find(
        (h) => h.action === EVariationHistoryAction.CONTRACT_VALUE_ADJUSTED,
      )!;
      expect(value.before).toEqual({ currentValueMinor: '45000000000' });
      expect(value.after).toEqual({ currentValueMinor: '48000000000' });
      expect(world.state.activity.map((a) => a.action)).toEqual(
        expect.arrayContaining([
          'variation.approved',
          'contract.value_adjusted',
          'contract.end_date_revised',
        ]),
      );
    });

    it('recalculates from every approved variation, including reductions', async () => {
      const first = await submitted();
      await world.service.decide(PM, first.id, {
        decision: EVariationDecision.APPROVED,
        reason: 'Yes',
      });
      const second = await submitted({
        amountDeltaMinor: '-1000000000',
        timeAdjustmentDays: -10,
      });
      await world.service.decide(PM, second.id, {
        decision: EVariationDecision.APPROVED,
        reason: 'Yes',
      });
      expect(world.state.contract.currentValueMinor).toBe('47000000000');
      expect(world.state.contract.revisedEndDate).toBe('2027-12-20');
    });

    it('leaves the end date of a scope-only variation alone', async () => {
      world.setContract({ revisedEndDate: '2028-01-15' });
      const variation = await submitted({
        category: EContractVariationCategory.SCOPE,
        amountDeltaMinor: '0',
        timeAdjustmentDays: 0,
      });
      await world.service.decide(PM, variation.id, {
        decision: EVariationDecision.APPROVED,
        reason: 'Scope only',
      });
      expect(world.state.contract.revisedEndDate).toBe('2028-01-15');
      expect(world.state.contract.currentValueMinor).toBe('45000000000');
    });

    it('rejects with a reason, changing nothing on the contract', async () => {
      const variation = await submitted();
      await expect(
        world.service.decide(PM, variation.id, {
          decision: EVariationDecision.REJECTED,
          reason: '',
        }),
      ).rejects.toThrow(/reason/);
      const rejected = await world.service.decide(PM, variation.id, {
        decision: EVariationDecision.REJECTED,
        reason: 'Covered by the original scope.',
      });
      expect(rejected.status).toBe(EContractVariationStatus.REJECTED);
      expect(world.state.contract.currentValueMinor).toBe('45000000000');
      expect(world.state.contract.revisedEndDate).toBeNull();
    });

    it('leaves pending variations out of the contract value', async () => {
      await submitted();
      const summary = await world.service.summary(PM);
      expect(summary).toMatchObject({
        currentValueMinor: '45000000000',
        pendingCount: 1,
        approvedCount: 0,
        pendingAmountMinor: '3000000000',
      });
    });

    it('can’t decide twice: a repeated approval changes nothing', async () => {
      const variation = await submitted();
      await world.service.decide(PM, variation.id, {
        decision: EVariationDecision.APPROVED,
        reason: 'Yes',
      });
      await expect(
        world.service.decide(PM, variation.id, {
          decision: EVariationDecision.APPROVED,
          reason: 'Yes again',
        }),
      ).rejects.toThrow(/approved variation can’t be decided/);
      expect(world.state.contract.currentValueMinor).toBe('48000000000');
      expect(world.state.approvals).toHaveLength(1);
    });

    it('can’t edit an approved variation; a new one refers to it', async () => {
      const variation = await submitted();
      await world.service.decide(PM, variation.id, {
        decision: EVariationDecision.APPROVED,
        reason: 'Yes',
      });
      await expect(
        world.service.update(LEAD, variation.id, { title: 'Changed' }),
      ).rejects.toThrow(/raise a new variation/);
      const amendment = await world.service.create(
        LEAD,
        draft({
          supersedesVariationId: variation.id,
          amountDeltaMinor: '-500000000',
          timeAdjustmentDays: 0,
          category: EContractVariationCategory.COST,
        }),
      );
      expect(amendment.supersedes).toMatchObject({
        id: variation.id,
        referenceNumber: 'VAR-001',
      });
    });

    it('refuses to amend a variation that isn’t approved', async () => {
      const variation = await submitted();
      await expect(
        world.service.create(
          LEAD,
          draft({ supersedesVariationId: variation.id }),
        ),
      ).rejects.toThrow(/approved variation/);
    });

    it('is the only client role that decides', async () => {
      const variation = await submitted();
      await expect(
        world.service.decide(as('u-engineer'), variation.id, {
          decision: EVariationDecision.APPROVED,
          reason: 'Yes',
        }),
      ).rejects.toThrow(/Only the Client Project Manager can/);
    });

    it('shows open variations naming the same stage', async () => {
      const first = await submitted();
      const second = await submitted({ title: 'More drainage' });
      const detail = await world.service.get(PM, second.id);
      expect(detail.overlaps).toEqual([
        expect.objectContaining({
          variationId: first.id,
          sharedStageIds: ['01J000000000000000000STG01'],
        }),
      ]);
    });
  });

  describe('second approval (10% threshold)', () => {
    const LARGE = {
      amountDeltaMinor: '4500000000',
      category: EContractVariationCategory.COST,
      timeAdjustmentDays: 0,
    };

    it('needs the client Company Administrator at exactly 10%', async () => {
      const variation = await submitted(LARGE);
      expect(variation.requiresSecondApproval).toBe(true);
      const first = await world.service.decide(PM, variation.id, {
        decision: EVariationDecision.APPROVED,
        reason: 'Justified.',
      });
      expect(first.status).toBe(
        EContractVariationStatus.PENDING_SECOND_APPROVAL,
      );
      // Not yet applied.
      expect(world.state.contract.currentValueMinor).toBe('45000000000');

      const listed = await world.service.listSecondApprovals(ADMIN, {
        page: 1,
        limit: 20,
      });
      expect(listed.data.map(({ id }) => id)).toEqual([variation.id]);
      const approved = await world.service.secondDecision(ADMIN, variation.id, {
        decision: EVariationDecision.APPROVED,
        reason: 'Board agreed.',
      });
      expect(approved.status).toBe(EContractVariationStatus.APPROVED);
      expect(approved.approvals.map(({ step }) => step)).toEqual([
        'initial',
        'second',
      ]);
      expect(world.state.contract.currentValueMinor).toBe('49500000000');
      const second = world.state.history.find(
        (h) => h.action === EVariationHistoryAction.SECOND_APPROVED,
      )!;
      expect(second).toMatchObject({
        actorCompanyUserId: 'm-admin',
        actorRole: 'Company Administrator',
      });
    });

    it('adds up smaller variations so they can’t be split to avoid it', async () => {
      const first = await submitted({
        ...LARGE,
        amountDeltaMinor: '2500000000',
      });
      await world.service.decide(PM, first.id, {
        decision: EVariationDecision.APPROVED,
        reason: 'Yes',
      });
      const second = await submitted({
        ...LARGE,
        amountDeltaMinor: '2000000000',
      });
      expect(second.requiresSecondApproval).toBe(true);
    });

    it('counts other pending variations when the manager decides', async () => {
      const a = await submitted({ ...LARGE, amountDeltaMinor: '2000000000' });
      const b = await submitted({ ...LARGE, amountDeltaMinor: '2500000000' });
      // `a` was below the threshold when submitted; `b` is now pending too.
      expect(a.requiresSecondApproval).toBe(false);
      const decided = await world.service.decide(PM, a.id, {
        decision: EVariationDecision.APPROVED,
        reason: 'Yes',
      });
      expect(decided.status).toBe(
        EContractVariationStatus.PENDING_SECOND_APPROVAL,
      );
      expect(decided.threshold?.pendingVariationIds).toEqual([b.id]);
    });

    it('rejects at second approval, changing nothing on the contract', async () => {
      const variation = await submitted(LARGE);
      await world.service.decide(PM, variation.id, {
        decision: EVariationDecision.APPROVED,
        reason: 'Yes',
      });
      const rejected = await world.service.secondDecision(ADMIN, variation.id, {
        decision: EVariationDecision.REJECTED,
        reason: 'Over budget.',
      });
      expect(rejected.status).toBe(EContractVariationStatus.REJECTED);
      expect(world.state.contract.currentValueMinor).toBe('45000000000');
    });

    it('can’t be given before the Client Project Manager approves', async () => {
      const variation = await submitted(LARGE);
      await expect(
        world.service.secondDecision(ADMIN, variation.id, {
          decision: EVariationDecision.APPROVED,
          reason: 'Yes',
        }),
      ).rejects.toThrow(/submitted variation can’t be given a second approval/);
    });

    it('must come from a different person than the first approval', async () => {
      const variation = await submitted(LARGE);
      const PMADMIN = as('u-pmadmin');
      await world.service.decide(PMADMIN, variation.id, {
        decision: EVariationDecision.APPROVED,
        reason: 'Yes',
      });
      await expect(
        world.service.secondDecision(PMADMIN, variation.id, {
          decision: EVariationDecision.APPROVED,
          reason: 'Yes',
        }),
      ).rejects.toThrow(/different person/);
      expect(world.state.approvals).toHaveLength(1);
    });

    it('is refused to the contractor’s Company Administrator', async () => {
      const variation = await submitted(LARGE);
      await world.service.decide(PM, variation.id, {
        decision: EVariationDecision.APPROVED,
        reason: 'Yes',
      });
      await expect(
        world.service.secondDecision(as('u-kadmin'), variation.id, {
          decision: EVariationDecision.APPROVED,
          reason: 'Yes',
        }),
      ).rejects.toThrow(/Company Administrator of the client company/);
      await expect(
        world.service.listSecondApprovals(as('u-kadmin'), {
          page: 1,
          limit: 20,
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('is refused to a client member who isn’t a Company Administrator', async () => {
      const variation = await submitted(LARGE);
      await world.service.decide(PM, variation.id, {
        decision: EVariationDecision.APPROVED,
        reason: 'Yes',
      });
      await expect(
        world.service.secondDecision(PM, variation.id, {
          decision: EVariationDecision.APPROVED,
          reason: 'Yes',
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('opens no Project workspace to the Company Administrator', async () => {
      await expect(
        world.service.list(ADMIN, { page: 1, limit: 20 }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('shows the second approver only variations that need them', async () => {
      const small = await submitted();
      await expect(
        world.service.getSecondApproval(ADMIN, small.id),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('can’t give the second approval twice', async () => {
      const variation = await submitted(LARGE);
      await world.service.decide(PM, variation.id, {
        decision: EVariationDecision.APPROVED,
        reason: 'Yes',
      });
      await world.service.secondDecision(ADMIN, variation.id, {
        decision: EVariationDecision.APPROVED,
        reason: 'Yes',
      });
      await expect(
        world.service.secondDecision(ADMIN, variation.id, {
          decision: EVariationDecision.APPROVED,
          reason: 'Again',
        }),
      ).rejects.toThrow(/approved variation can’t be given a second approval/);
      expect(world.state.contract.currentValueMinor).toBe('49500000000');
    });
  });

  describe('consistency', () => {
    it('rolls everything back when a step fails: no partial contract update', async () => {
      const variation = await submitted();
      const historyBefore = world.state.history.length;
      // The contract leaves the active state between the reads and the decision.
      world.setContract({ status: EContractStatus.SUSPENDED });
      await expect(
        world.service.decide(PM, variation.id, {
          decision: EVariationDecision.APPROVED,
          reason: 'Yes',
        }),
      ).rejects.toThrow(/while the contract is active/);
      expect(world.state.approvals).toHaveLength(0);
      expect(world.state.history).toHaveLength(historyBefore);
      expect(world.state.contract.currentValueMinor).toBe('45000000000');
    });

    it('needs an active contract to raise a variation', async () => {
      world.setContract({ status: EContractStatus.DRAFT });
      await expect(world.service.create(LEAD, draft())).rejects.toThrow(
        /while the contract is active/,
      );
    });

    it('records every step in the history', async () => {
      const variation = await submitted({
        amountDeltaMinor: '4500000000',
        category: EContractVariationCategory.COST,
        timeAdjustmentDays: 0,
      });
      await world.service.startReview(PM, variation.id);
      await world.service.decide(PM, variation.id, {
        decision: EVariationDecision.APPROVED,
        reason: 'Yes',
      });
      await world.service.secondDecision(ADMIN, variation.id, {
        decision: EVariationDecision.APPROVED,
        reason: 'Yes',
      });
      const history = await world.service.history(LEAD, variation.id);
      expect(history.map(({ action }) => action)).toEqual([
        EVariationHistoryAction.CREATED,
        EVariationHistoryAction.SUBMITTED,
        EVariationHistoryAction.REVIEW_STARTED,
        EVariationHistoryAction.INITIAL_APPROVED,
        EVariationHistoryAction.SECOND_APPROVAL_REQUIRED,
        EVariationHistoryAction.SECOND_APPROVED,
        EVariationHistoryAction.CONTRACT_VALUE_ADJUSTED,
        EVariationHistoryAction.APPROVED,
      ]);
      for (const entry of history) {
        expect(entry.actorCompanyUserId).toBeTruthy();
        expect(entry.actorCompanyId).toBeTruthy();
        expect(entry.actorRole).toBeTruthy();
      }
    });
  });
});
