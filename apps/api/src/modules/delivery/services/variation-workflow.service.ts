import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  contractRoleLabel,
  EClientContractRole,
  ECompanyRole,
  EContractStatus,
  EContractVariationStatus,
  EContractorContractRole,
  EDocumentCategory,
  EDocumentVisibility,
  EPartyType,
  EVariationApprovalStep,
  EVariationDecision,
  EVariationHistoryAction,
  type ContractRole,
  type ContractVariation as ContractVariationResponse,
  type ContractVariationDetail,
  type ContractVariationHistoryEntry,
  type ContractVariationListQuery,
  type ContractVariationOverlap,
  type ContractVariationSummary,
  type CreateContractVariationRequest,
  type DecideContractVariationRequest,
  type IPaginatedResponse,
  type UpdateContractVariationRequest,
} from '@contractflow/contracts-schema';
import type { ActivityEntryInput } from '../../../common/application/activity-entry';
import {
  pageOffset,
  toPaginatedResponse,
} from '../../../common/application/pagination';
import type { IPageQuery } from '../../../common/application/pagination.interface';
import type { IContractCompanyScope } from '../../../common/database/repositories/contract-scope.interface';
import { toDateOnly } from '../../../common/dto/response-values';
import type { ContractParty } from '../../contract/entities/contract-party.entity';
import type { Contract } from '../../contract/entities/contract.entity';
import { ContractAccessService } from '../../contract/services/contract-access.service';
import type { CompanyUser } from '../../identity/entities/company-user.entity';
import {
  toContractVariationResponse,
  toVariationApprovalResponse,
  toVariationEvidenceResponse,
  toVariationHistoryResponse,
  toVariationThresholdResponse,
} from '../dto/variation-response.dto';
import type { ContractVariation } from '../entities/contract-variation.entity';
import {
  VARIATION_WORKFLOW_READER,
  VARIATION_WORKFLOW_UNIT_OF_WORK,
  type IVariationWorkflowContext,
  type IVariationWorkflowReader,
  type IVariationWorkflowUnitOfWork,
} from '../interface/variation-workflow-persistence.interface';
import type { IVariationVisibility } from '../repositories/contract-variation.repository';
import {
  assertCategoryMatches,
  assertVariationEditable,
  assertVariationTransition,
  calculateThreshold,
  currentContractValue,
  requireReason,
  revisedEndDate,
  variationReference,
  type IVariationThresholdSnapshot,
} from './variation-workflow.rules';

/** The request's identity and headers; access is decided from them. */
export interface VariationCaller {
  userId: string;
  companyId: string;
  contractId: string;
}

type Scope = IContractCompanyScope;

interface Actor {
  member: CompanyUser;
  party: ContractParty;
  /** The role the action is taken as, for the history. */
  role: string;
}

/** Raises and manages variations: the awarded party's Contractor Project Lead. */
const LEAD = {
  role: EContractorContractRole.CONTRACTOR_PROJECT_LEAD,
  partyType: EPartyType.AWARDED,
} as const;

/** Reviews and decides first: the awarding party's Client Project Manager. */
const MANAGER = {
  role: EClientContractRole.CLIENT_PROJECT_MANAGER,
  partyType: EPartyType.AWARDING,
} as const;

const COMPANY_ADMIN_ROLE = 'Company Administrator';

/** Supporting documents both parties' Project roles can open. */
const EVIDENCE_CATEGORIES: readonly string[] = [
  EDocumentCategory.CERTIFICATE,
  EDocumentCategory.CONTRACT,
  EDocumentCategory.REPORT,
  EDocumentCategory.OTHER,
];

/**
 * Contract variations (Variation Decision Register D-01 to D-10).
 *
 * The Contractor Project Lead drafts, submits, answers requests for more
 * information and may withdraw before final approval. The Client Project
 * Manager reviews and decides first. When the cumulative financial exposure
 * reaches 10% of the original contract value, an active Company
 * Administrator of the awarding company must also approve, and must be a
 * different person. Approval applies the amount and days to the contract's
 * current value and revised end date, derived from every approved
 * variation; stages and milestones are named, never changed.
 *
 * Every change is one transaction with its history and activity rows. The
 * variation row is locked, and its status re-checked, inside the
 * transaction, so a repeated or concurrent request can't apply a decision
 * twice. Threshold decisions and contract recalculation also lock the
 * contract, so they are serialized.
 *
 * Access: Project workspace roles through `ContractAccessService.authorize`,
 * then the exact role on the right side inside the transaction. The second
 * approver is checked through `authorizeContractOversight` (an active Company
 * Administrator of the awarding party), which opens only the variations that
 * need their approval, never the workspace.
 */
@Injectable()
export class VariationWorkflowService {
  constructor(
    private readonly access: ContractAccessService,
    @Inject(VARIATION_WORKFLOW_UNIT_OF_WORK)
    private readonly unitOfWork: IVariationWorkflowUnitOfWork,
    @Inject(VARIATION_WORKFLOW_READER)
    private readonly reader: IVariationWorkflowReader,
  ) {}

  // --- Reads (Project workspace) -------------------------------------------

  async list(
    caller: VariationCaller,
    query: ContractVariationListQuery & IPageQuery,
  ): Promise<IPaginatedResponse<ContractVariationResponse>> {
    const { scope, visibility } = await this.authorizeReader(caller);
    return this.page(scope, visibility, query);
  }

  async get(
    caller: VariationCaller,
    variationId: string,
  ): Promise<ContractVariationDetail> {
    const { scope, visibility } = await this.authorizeReader(caller);
    return this.detail(scope, visibility, variationId);
  }

  async history(
    caller: VariationCaller,
    variationId: string,
  ): Promise<ContractVariationHistoryEntry[]> {
    const { scope, visibility } = await this.authorizeReader(caller);
    await this.requireVisible(scope, visibility, variationId);
    return (await this.reader.history(scope, variationId)).map(
      toVariationHistoryResponse,
    );
  }

  async summary(caller: VariationCaller): Promise<ContractVariationSummary> {
    const { scope } = await this.authorizeReader(caller);
    const terms = await this.reader.contractTerms(scope);
    if (!terms) throw new NotFoundException('Contract was not found.');
    const [approved, open] = await Promise.all([
      this.reader.approvedVariations(scope),
      this.reader.openVariations(scope),
    ]);
    const sum = (rows: ContractVariation[]) =>
      rows
        .reduce((total, row) => total + BigInt(row.amountDeltaMinor), 0n)
        .toString();
    const days = (rows: ContractVariation[]) =>
      rows.reduce((total, row) => total + row.timeAdjustmentDays, 0);
    return {
      currencyCode: terms.currencyCode,
      originalValueMinor: terms.originalValueMinor,
      currentValueMinor: terms.currentValueMinor,
      endDate: terms.endDate,
      revisedEndDate: terms.revisedEndDate,
      approvedCount: approved.length,
      pendingCount: open.length,
      approvedAmountMinor: sum(approved),
      pendingAmountMinor: sum(open),
      approvedTimeDays: days(approved),
      pendingTimeDays: days(open),
    };
  }

  // --- Contractor Project Lead ---------------------------------------------

  async create(
    caller: VariationCaller,
    request: CreateContractVariationRequest,
  ): Promise<ContractVariationDetail> {
    const scope = await this.authorizeProject(caller);
    const id = await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireRole(
        context,
        scope,
        caller,
        LEAD,
        'raise a variation',
      );
      // Update lock: the sequence and reference are taken one at a time.
      const contract = await this.lockContract(context, scope, actor, 'update');
      assertActive(contract, 'raised');
      const amount = BigInt(request.amountDeltaMinor);
      assertCategoryMatches(
        request.category,
        amount,
        request.timeAdjustmentDays,
      );
      if (request.supersedesVariationId) {
        await this.requireApproved(
          context,
          scope,
          request.supersedesVariationId,
        );
      }
      const stageIds = unique(request.affectedStageIds ?? []);
      const milestoneIds = unique(request.affectedMilestoneIds ?? []);
      await this.assertImpacts(context, scope, stageIds, milestoneIds);
      const evidence = await this.resolveEvidence(
        context,
        scope,
        actor,
        request.evidence ?? [],
      );

      const sequence = await context.variations.nextSequence(scope);
      const now = new Date();
      const variation = await context.variations.append(scope, {
        raisedByPartyId: actor.party.id,
        sequence,
        referenceNumber: variationReference(sequence),
        title: request.title.trim(),
        description: request.description.trim(),
        justification: request.justification.trim(),
        category: request.category,
        variationType: null,
        status: EContractVariationStatus.DRAFT,
        amountDeltaMinor: amount.toString(),
        currencyCode: contract.currencyCode,
        timeAdjustmentDays: request.timeAdjustmentDays,
        scopeImpact: request.scopeImpact?.trim() || null,
        scheduleImpact: request.scheduleImpact?.trim() || null,
        originalValueMinor: contract.originalValueMinor,
        originalEndDate: toDateOnly(contract.endDate),
        supersedesVariationId: request.supersedesVariationId ?? null,
        requiresSecondApproval: null,
        thresholdSnapshot: null,
        createdById: actor.member.id,
        submittedAt: null,
        submittedById: null,
        decidedAt: null,
        decidedById: null,
        decisionReason: null,
      });
      await context.impacts.replace(
        scope,
        variation.id,
        stageIds,
        milestoneIds,
      );
      await context.evidence.replace(scope, variation.id, evidence);
      await this.recordHistory(context, scope, actor, variation, {
        action: EVariationHistoryAction.CREATED,
        fromStatus: null,
        toStatus: EContractVariationStatus.DRAFT,
        after: contentOf(variation, stageIds, milestoneIds, evidence),
        occurredAt: now,
      });
      await this.recordActivity(context, scope, actor, variation, {
        action: 'variation.created',
        summary: `Drafted variation ${variation.referenceNumber}: ${variation.title}.`,
        occurredAt: now,
      });
      return variation.id;
    });
    return this.detail(scope, await this.visibilityFor(scope), id);
  }

  async update(
    caller: VariationCaller,
    variationId: string,
    request: UpdateContractVariationRequest,
  ): Promise<ContractVariationDetail> {
    const scope = await this.authorizeProject(caller);
    await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireRole(
        context,
        scope,
        caller,
        LEAD,
        'change a variation',
      );
      const contract = await this.lockContract(context, scope, actor, 'share');
      assertActive(contract, 'changed');
      const variation = await this.lockOwn(context, scope, actor, variationId);
      assertVariationEditable(variation.status);

      const before = await this.currentContent(context, scope, variation);
      const changes: Partial<ContractVariation> = {};
      if (request.title !== undefined) changes.title = request.title.trim();
      if (request.description !== undefined) {
        changes.description = request.description.trim();
      }
      if (request.justification !== undefined) {
        changes.justification = request.justification.trim();
      }
      if (request.category !== undefined) changes.category = request.category;
      if (request.amountDeltaMinor !== undefined) {
        changes.amountDeltaMinor = BigInt(request.amountDeltaMinor).toString();
      }
      if (request.timeAdjustmentDays !== undefined) {
        changes.timeAdjustmentDays = request.timeAdjustmentDays;
      }
      if (request.scopeImpact !== undefined) {
        changes.scopeImpact = request.scopeImpact?.trim() || null;
      }
      if (request.scheduleImpact !== undefined) {
        changes.scheduleImpact = request.scheduleImpact?.trim() || null;
      }
      if (request.supersedesVariationId !== undefined) {
        if (request.supersedesVariationId) {
          await this.requireApproved(
            context,
            scope,
            request.supersedesVariationId,
          );
        }
        changes.supersedesVariationId = request.supersedesVariationId ?? null;
      }
      assertCategoryMatches(
        changes.category ?? variation.category,
        BigInt(changes.amountDeltaMinor ?? variation.amountDeltaMinor),
        changes.timeAdjustmentDays ?? variation.timeAdjustmentDays,
      );

      let stageIds = before.affectedStageIds;
      let milestoneIds = before.affectedMilestoneIds;
      if (request.affectedStageIds || request.affectedMilestoneIds) {
        stageIds = unique(request.affectedStageIds ?? stageIds);
        milestoneIds = unique(request.affectedMilestoneIds ?? milestoneIds);
        await this.assertImpacts(context, scope, stageIds, milestoneIds);
        await context.impacts.replace(
          scope,
          variation.id,
          stageIds,
          milestoneIds,
        );
      }
      let evidence = before.evidence;
      if (request.evidence) {
        evidence = await this.resolveEvidence(
          context,
          scope,
          actor,
          request.evidence,
        );
        await context.evidence.replace(scope, variation.id, evidence);
      }
      const updated = Object.keys(changes).length
        ? await context.variations.update(scope, variation.id, changes)
        : variation;
      const after = contentOf(updated, stageIds, milestoneIds, evidence);
      const changed = diff(before as unknown as Record<string, unknown>, after);
      if (!changed) return;
      const now = new Date();
      await this.recordHistory(context, scope, actor, updated, {
        action: EVariationHistoryAction.UPDATED,
        fromStatus: updated.status,
        toStatus: updated.status,
        before: changed.before,
        after: changed.after,
        occurredAt: now,
      });
      await this.recordActivity(context, scope, actor, updated, {
        action: 'variation.updated',
        summary: `Changed variation ${updated.referenceNumber}: ${updated.title}.`,
        changes: changed,
        occurredAt: now,
      });
    });
    return this.detail(scope, await this.visibilityFor(scope), variationId);
  }

  async submit(
    caller: VariationCaller,
    variationId: string,
  ): Promise<ContractVariationDetail> {
    const scope = await this.authorizeProject(caller);
    await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireRole(
        context,
        scope,
        caller,
        LEAD,
        'submit a variation',
      );
      // Update lock: the threshold sees every other variation as it stands.
      const contract = await this.lockContract(context, scope, actor, 'update');
      assertActive(contract, 'submitted');
      const variation = await this.lockOwn(context, scope, actor, variationId);
      assertVariationTransition(variation.status, 'submit');
      await this.requireEvidence(context, scope, variation.id);

      const now = new Date();
      const threshold = await this.threshold(
        context,
        scope,
        variation,
        now,
        'submission',
      );
      const updated = await context.variations.update(scope, variation.id, {
        status: EContractVariationStatus.SUBMITTED,
        submittedAt: now,
        submittedById: actor.member.id,
        requiresSecondApproval: threshold.requiresSecondApproval,
        thresholdSnapshot: threshold,
      });
      const content = await this.currentContent(context, scope, updated);
      await this.recordHistory(context, scope, actor, updated, {
        action: EVariationHistoryAction.SUBMITTED,
        fromStatus: variation.status,
        toStatus: updated.status,
        after: {
          ...content,
          requiresSecondApproval: threshold.requiresSecondApproval,
        },
        metadata: { threshold },
        occurredAt: now,
      });
      await this.recordActivity(context, scope, actor, updated, {
        action: 'variation.submitted',
        summary: `Submitted variation ${updated.referenceNumber} for the client’s review.`,
        changes: {
          before: { status: variation.status },
          after: { status: updated.status },
        },
        metadata: { requiresSecondApproval: threshold.requiresSecondApproval },
        occurredAt: now,
      });
    });
    return this.detail(scope, await this.visibilityFor(scope), variationId);
  }

  async resubmit(
    caller: VariationCaller,
    variationId: string,
    response: string,
  ): Promise<ContractVariationDetail> {
    const scope = await this.authorizeProject(caller);
    const answer = requireReason(
      response,
      'the information the client asked for',
    );
    await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireRole(
        context,
        scope,
        caller,
        LEAD,
        'resubmit a variation',
      );
      const contract = await this.lockContract(context, scope, actor, 'update');
      assertActive(contract, 'resubmitted');
      const variation = await this.lockOwn(context, scope, actor, variationId);
      assertVariationTransition(variation.status, 'resubmit');
      await this.requireEvidence(context, scope, variation.id);

      const now = new Date();
      const threshold = await this.threshold(
        context,
        scope,
        variation,
        now,
        'resubmission',
      );
      const updated = await context.variations.update(scope, variation.id, {
        status: EContractVariationStatus.RESUBMITTED,
        submittedAt: now,
        submittedById: actor.member.id,
        requiresSecondApproval: threshold.requiresSecondApproval,
        thresholdSnapshot: threshold,
      });
      const content = await this.currentContent(context, scope, updated);
      await this.recordHistory(context, scope, actor, updated, {
        action: EVariationHistoryAction.RESUBMITTED,
        fromStatus: variation.status,
        toStatus: updated.status,
        reason: answer,
        after: {
          ...content,
          requiresSecondApproval: threshold.requiresSecondApproval,
        },
        metadata: { threshold },
        occurredAt: now,
      });
      await this.recordActivity(context, scope, actor, updated, {
        action: 'variation.resubmitted',
        summary: `Answered the client and resubmitted variation ${updated.referenceNumber}.`,
        reason: answer,
        occurredAt: now,
      });
    });
    return this.detail(scope, await this.visibilityFor(scope), variationId);
  }

  async withdraw(
    caller: VariationCaller,
    variationId: string,
    reason: string,
  ): Promise<ContractVariationDetail> {
    const scope = await this.authorizeProject(caller);
    const why = requireReason(reason, 'withdrawing the variation');
    await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireRole(
        context,
        scope,
        caller,
        LEAD,
        'withdraw a variation',
      );
      await this.lockContract(context, scope, actor, 'share');
      const variation = await this.lockOwn(context, scope, actor, variationId);
      assertVariationTransition(variation.status, 'withdraw');
      const now = new Date();
      const updated = await context.variations.update(scope, variation.id, {
        status: EContractVariationStatus.WITHDRAWN,
        decidedAt: now,
        decidedById: actor.member.id,
        decisionReason: why,
      });
      await this.recordHistory(context, scope, actor, updated, {
        action: EVariationHistoryAction.WITHDRAWN,
        fromStatus: variation.status,
        toStatus: updated.status,
        reason: why,
        occurredAt: now,
      });
      await this.recordActivity(context, scope, actor, updated, {
        action: 'variation.withdrawn',
        summary: `Withdrew variation ${updated.referenceNumber}.`,
        reason: why,
        occurredAt: now,
      });
    });
    return this.detail(scope, await this.visibilityFor(scope), variationId);
  }

  // --- Client Project Manager ------------------------------------------------

  async startReview(
    caller: VariationCaller,
    variationId: string,
  ): Promise<ContractVariationDetail> {
    const scope = await this.authorizeProject(caller);
    await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireRole(
        context,
        scope,
        caller,
        MANAGER,
        'review a variation',
      );
      await this.lockContract(context, scope, actor, 'share');
      const variation = await this.lockSubmitted(context, scope, variationId);
      assertVariationTransition(variation.status, 'startReview');
      const now = new Date();
      const updated = await context.variations.update(scope, variation.id, {
        status: EContractVariationStatus.UNDER_REVIEW,
      });
      await this.recordHistory(context, scope, actor, updated, {
        action: EVariationHistoryAction.REVIEW_STARTED,
        fromStatus: variation.status,
        toStatus: updated.status,
        occurredAt: now,
      });
      await this.recordActivity(context, scope, actor, updated, {
        action: 'variation.review_started',
        summary: `Started reviewing variation ${updated.referenceNumber}.`,
        occurredAt: now,
      });
    });
    return this.detail(scope, await this.visibilityFor(scope), variationId);
  }

  async requestInformation(
    caller: VariationCaller,
    variationId: string,
    reason: string,
  ): Promise<ContractVariationDetail> {
    const scope = await this.authorizeProject(caller);
    const why = requireReason(reason, 'asking for more information');
    await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireRole(
        context,
        scope,
        caller,
        MANAGER,
        'ask for more information',
      );
      const contract = await this.lockContract(context, scope, actor, 'share');
      assertActive(contract, 'reviewed');
      const variation = await this.lockSubmitted(context, scope, variationId);
      assertVariationTransition(variation.status, 'requestInformation');
      const now = new Date();
      const updated = await context.variations.update(scope, variation.id, {
        status: EContractVariationStatus.MORE_INFORMATION_REQUIRED,
      });
      await this.recordHistory(context, scope, actor, updated, {
        action: EVariationHistoryAction.INFORMATION_REQUESTED,
        fromStatus: variation.status,
        toStatus: updated.status,
        reason: why,
        occurredAt: now,
      });
      await this.recordActivity(context, scope, actor, updated, {
        action: 'variation.information_requested',
        summary: `Asked for more information on variation ${updated.referenceNumber}.`,
        reason: why,
        occurredAt: now,
      });
    });
    return this.detail(scope, await this.visibilityFor(scope), variationId);
  }

  /**
   * The Client Project Manager's decision. Approval is final below the
   * threshold; at or above it, the variation waits for the second approval.
   */
  async decide(
    caller: VariationCaller,
    variationId: string,
    request: DecideContractVariationRequest,
  ): Promise<ContractVariationDetail> {
    const scope = await this.authorizeProject(caller);
    const why = requireReason(request.reason, 'the decision');
    await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireRole(
        context,
        scope,
        caller,
        MANAGER,
        'decide on a variation',
      );
      const contract = await this.lockContract(context, scope, actor, 'update');
      assertActive(contract, 'decided');
      const variation = await this.lockSubmitted(context, scope, variationId);
      assertVariationTransition(variation.status, 'initialDecision');
      await this.assertNotSubmitter(context, caller, variation);
      const now = new Date();

      await context.approvals.append(scope, {
        variationId: variation.id,
        step: EVariationApprovalStep.INITIAL,
        decision: request.decision,
        decidedById: actor.member.id,
        decidedByCompanyId: actor.member.companyId,
        reason: why,
        decidedAt: now,
      });

      if (request.decision === EVariationDecision.REJECTED) {
        await this.reject(context, scope, actor, variation, why, now);
        return;
      }

      // Revalidated now, and never relaxed: once a submission needed the
      // second approval, it still does.
      const threshold = await this.threshold(
        context,
        scope,
        variation,
        now,
        'initial_decision',
      );
      const requiresSecond =
        threshold.requiresSecondApproval ||
        variation.requiresSecondApproval === true;
      await this.recordHistory(context, scope, actor, variation, {
        action: EVariationHistoryAction.INITIAL_APPROVED,
        fromStatus: variation.status,
        toStatus: requiresSecond
          ? EContractVariationStatus.PENDING_SECOND_APPROVAL
          : EContractVariationStatus.APPROVED,
        reason: why,
        metadata: { threshold, requiresSecondApproval: requiresSecond },
        occurredAt: now,
      });
      if (!requiresSecond) {
        await this.approve(
          context,
          scope,
          actor,
          contract,
          variation,
          why,
          now,
          threshold,
        );
        return;
      }
      const updated = await context.variations.update(scope, variation.id, {
        status: EContractVariationStatus.PENDING_SECOND_APPROVAL,
        requiresSecondApproval: true,
        thresholdSnapshot: { ...threshold, requiresSecondApproval: true },
      });
      await this.recordHistory(context, scope, actor, updated, {
        action: EVariationHistoryAction.SECOND_APPROVAL_REQUIRED,
        fromStatus: variation.status,
        toStatus: updated.status,
        metadata: { threshold },
        occurredAt: now,
      });
      await this.recordActivity(context, scope, actor, updated, {
        action: 'variation.second_approval_requested',
        summary: `Approved variation ${updated.referenceNumber}; it now needs the Company Administrator’s second approval.`,
        reason: why,
        metadata: {
          cumulativeExposureMinor: threshold.cumulativeExposureMinor,
          thresholdMinor: threshold.thresholdMinor,
        },
        occurredAt: now,
      });
    });
    return this.detail(scope, await this.visibilityFor(scope), variationId);
  }

  // --- Client Company Administrator (second approval) -------------------------

  async listSecondApprovals(
    caller: VariationCaller,
    query: ContractVariationListQuery & IPageQuery,
  ): Promise<IPaginatedResponse<ContractVariationResponse>> {
    const scope = await this.authorizeSecondApprover(caller);
    return this.page(scope, SECOND_APPROVER_VISIBILITY, query);
  }

  async getSecondApproval(
    caller: VariationCaller,
    variationId: string,
  ): Promise<ContractVariationDetail> {
    const scope = await this.authorizeSecondApprover(caller);
    return this.detail(scope, SECOND_APPROVER_VISIBILITY, variationId);
  }

  async secondApprovalHistory(
    caller: VariationCaller,
    variationId: string,
  ): Promise<ContractVariationHistoryEntry[]> {
    const scope = await this.authorizeSecondApprover(caller);
    await this.requireVisible(scope, SECOND_APPROVER_VISIBILITY, variationId);
    return (await this.reader.history(scope, variationId)).map(
      toVariationHistoryResponse,
    );
  }

  /** The document version a second approver may download, if attached. */
  async secondApprovalEvidence(
    caller: VariationCaller,
    variationId: string,
    evidenceId: string,
  ): Promise<{ scope: Scope; documentId: string; documentVersionId: string }> {
    const scope = await this.authorizeSecondApprover(caller);
    await this.requireVisible(scope, SECOND_APPROVER_VISIBILITY, variationId);
    const evidence = (await this.reader.evidence(scope, variationId)).find(
      ({ id }) => id === evidenceId,
    );
    if (!evidence) throw new NotFoundException('Document was not found.');
    return {
      scope,
      documentId: evidence.documentId,
      documentVersionId: evidence.documentVersionId,
    };
  }

  async secondDecision(
    caller: VariationCaller,
    variationId: string,
    request: DecideContractVariationRequest,
  ): Promise<ContractVariationDetail> {
    const scope = await this.authorizeSecondApprover(caller);
    const why = requireReason(request.reason, 'the second decision');
    await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireSecondApprover(context, scope, caller);
      const contract = await this.lockContract(
        context,
        scope,
        actor,
        'update',
        true,
      );
      assertActive(contract, 'decided');
      const variation = await this.lockSubmitted(context, scope, variationId);
      assertVariationTransition(variation.status, 'secondDecision');
      if (variation.requiresSecondApproval !== true) {
        throw new ConflictException(
          'This variation doesn’t need a second approval.',
        );
      }
      const approvals = await context.approvals.listForVariation(
        scope,
        variation.id,
      );
      const initial = approvals.find(
        ({ step, decision }) =>
          step === EVariationApprovalStep.INITIAL &&
          decision === EVariationDecision.APPROVED,
      );
      if (!initial) {
        throw new ConflictException(
          'The Client Project Manager must approve the variation first.',
        );
      }
      await this.assertNotSubmitter(context, caller, variation);
      const initialUser = await context.memberships.userIdOf(
        initial.decidedById,
      );
      if (initialUser === caller.userId) {
        throw new ForbiddenException(
          'The second approval must come from a different person than the first.',
        );
      }
      const now = new Date();
      await context.approvals.append(scope, {
        variationId: variation.id,
        step: EVariationApprovalStep.SECOND,
        decision: request.decision,
        decidedById: actor.member.id,
        decidedByCompanyId: actor.member.companyId,
        reason: why,
        decidedAt: now,
      });
      if (request.decision === EVariationDecision.REJECTED) {
        await this.reject(context, scope, actor, variation, why, now, true);
        return;
      }
      await this.recordHistory(context, scope, actor, variation, {
        action: EVariationHistoryAction.SECOND_APPROVED,
        fromStatus: variation.status,
        toStatus: EContractVariationStatus.APPROVED,
        reason: why,
        occurredAt: now,
      });
      await this.approve(
        context,
        scope,
        actor,
        contract,
        variation,
        why,
        now,
        variation.thresholdSnapshot,
      );
    });
    return this.detail(scope, SECOND_APPROVER_VISIBILITY, variationId);
  }

  // --- Final outcomes ---------------------------------------------------------

  /**
   * Makes the variation approved and applies it: the current value and the
   * revised end date are recalculated from every approved variation, each
   * only when this one changes it (a scope-only variation leaves both, and
   * any older end date, as they are). Stages and milestones are untouched.
   */
  private async approve(
    context: IVariationWorkflowContext,
    scope: Scope,
    actor: Actor,
    contract: Contract,
    variation: ContractVariation,
    reason: string,
    now: Date,
    threshold: IVariationThresholdSnapshot | null,
  ): Promise<void> {
    const earlier = (await context.variations.listApproved(scope)).filter(
      ({ id }) => id !== variation.id,
    );
    const updated = await context.variations.update(scope, variation.id, {
      status: EContractVariationStatus.APPROVED,
      decidedAt: now,
      decidedById: actor.member.id,
      decisionReason: reason,
      ...(threshold ? { thresholdSnapshot: threshold } : {}),
    });
    const terms: {
      currentValueMinor?: string;
      revisedEndDate?: string | null;
    } = {};

    if (BigInt(variation.amountDeltaMinor) !== 0n) {
      const before = contract.currentValueMinor;
      const after = currentContractValue(contract.originalValueMinor, [
        ...earlier.map(({ amountDeltaMinor }) => amountDeltaMinor),
        variation.amountDeltaMinor,
      ]);
      terms.currentValueMinor = after;
      await this.recordHistory(context, scope, actor, updated, {
        action: EVariationHistoryAction.CONTRACT_VALUE_ADJUSTED,
        fromStatus: updated.status,
        toStatus: updated.status,
        before: { currentValueMinor: before },
        after: { currentValueMinor: after },
        metadata: {
          originalValueMinor: contract.originalValueMinor,
          approvedVariationIds: [...earlier.map(({ id }) => id), variation.id],
        },
        occurredAt: now,
      });
      await this.recordActivity(context, scope, actor, updated, {
        action: 'contract.value_adjusted',
        entityType: 'contract',
        entityId: scope.contractId,
        summary: `Variation ${updated.referenceNumber} changed the contract value.`,
        changes: {
          before: { currentValueMinor: before },
          after: { currentValueMinor: after },
        },
        metadata: { variationId: updated.id },
        occurredAt: now,
      });
    }

    if (variation.timeAdjustmentDays !== 0) {
      const before = contract.revisedEndDate
        ? toDateOnly(contract.revisedEndDate)
        : null;
      const after = revisedEndDate(toDateOnly(contract.endDate), [
        ...earlier.map(({ timeAdjustmentDays }) => timeAdjustmentDays),
        variation.timeAdjustmentDays,
      ]);
      terms.revisedEndDate = after;
      await this.recordHistory(context, scope, actor, updated, {
        action: EVariationHistoryAction.END_DATE_REVISED,
        fromStatus: updated.status,
        toStatus: updated.status,
        before: { revisedEndDate: before },
        after: { revisedEndDate: after },
        metadata: { endDate: toDateOnly(contract.endDate) },
        occurredAt: now,
      });
      await this.recordActivity(context, scope, actor, updated, {
        action: 'contract.end_date_revised',
        entityType: 'contract',
        entityId: scope.contractId,
        summary: `Variation ${updated.referenceNumber} changed the revised end date.`,
        changes: {
          before: { revisedEndDate: before },
          after: { revisedEndDate: after },
        },
        metadata: { variationId: updated.id },
        occurredAt: now,
      });
    }
    await context.contracts.updateVariedTerms(scope, terms);

    await this.recordHistory(context, scope, actor, updated, {
      action: EVariationHistoryAction.APPROVED,
      fromStatus: variation.status,
      toStatus: updated.status,
      reason,
      after: {
        amountDeltaMinor: updated.amountDeltaMinor,
        timeAdjustmentDays: updated.timeAdjustmentDays,
      },
      occurredAt: now,
    });
    await this.recordActivity(context, scope, actor, updated, {
      action: 'variation.approved',
      summary: `Approved variation ${updated.referenceNumber}: ${updated.title}.`,
      reason,
      changes: {
        before: { status: variation.status },
        after: { status: updated.status },
      },
      occurredAt: now,
    });
  }

  private async reject(
    context: IVariationWorkflowContext,
    scope: Scope,
    actor: Actor,
    variation: ContractVariation,
    reason: string,
    now: Date,
    secondStep = false,
  ): Promise<void> {
    const updated = await context.variations.update(scope, variation.id, {
      status: EContractVariationStatus.REJECTED,
      decidedAt: now,
      decidedById: actor.member.id,
      decisionReason: reason,
    });
    await this.recordHistory(context, scope, actor, updated, {
      action: EVariationHistoryAction.REJECTED,
      fromStatus: variation.status,
      toStatus: updated.status,
      reason,
      metadata: { step: secondStep ? 'second' : 'initial' },
      occurredAt: now,
    });
    await this.recordActivity(context, scope, actor, updated, {
      action: 'variation.rejected',
      summary: secondStep
        ? `Rejected variation ${updated.referenceNumber} at second approval.`
        : `Rejected variation ${updated.referenceNumber}.`,
      reason,
      changes: {
        before: { status: variation.status },
        after: { status: updated.status },
      },
      occurredAt: now,
    });
  }

  // --- Access -------------------------------------------------------------------

  /** Project workspace access; the scope it returns is used for every query. */
  private async authorizeProject(caller: VariationCaller): Promise<Scope> {
    const scope = await this.access.authorize(
      caller.userId,
      caller.companyId,
      caller.contractId,
      'project',
    );
    return { contractId: scope.contractId, companyId: scope.companyId };
  }

  private async authorizeReader(caller: VariationCaller) {
    const scope = await this.authorizeProject(caller);
    return { scope, visibility: await this.visibilityFor(scope) };
  }

  /** Drafts show only to the party that raised them. */
  private async visibilityFor(scope: Scope): Promise<IVariationVisibility> {
    return { viewerPartyId: await this.reader.ownPartyId(scope) };
  }

  /**
   * The second approver: an active Company Administrator of the awarding
   * company. Oversight lets them see the contract; it opens only the
   * variations that need their approval.
   */
  private async authorizeSecondApprover(
    caller: VariationCaller,
  ): Promise<Scope> {
    const oversight = await this.access.authorizeContractOversight(
      caller.userId,
      caller.companyId,
      caller.contractId,
    );
    if (
      !oversight.isCompanyAdmin ||
      oversight.party.partyType !== EPartyType.AWARDING
    ) {
      throw new ForbiddenException(
        'Only a Company Administrator of the client company can give the second approval.',
      );
    }
    return {
      contractId: oversight.scope.contractId,
      companyId: oversight.scope.companyId,
    };
  }

  /** The caller's exact role on the right side, checked in the transaction. */
  private async requireRole(
    context: IVariationWorkflowContext,
    scope: Scope,
    caller: VariationCaller,
    required: { role: ContractRole; partyType: EPartyType },
    what: string,
  ): Promise<Actor> {
    const member = await context.memberships.findActiveForUpdate(
      scope,
      caller.userId,
    );
    if (!member) {
      throw new ForbiddenException('Active company membership is required.');
    }
    const party = await context.parties.findOwnForShare(scope);
    if (!party) throw new NotFoundException('Contract was not found.');
    const holds =
      party.partyType === required.partyType &&
      (await context.roleAssignments.hasActiveRoleForShare(
        scope,
        member.id,
        party.id,
        required.role,
      ));
    if (!holds) {
      const contract = await context.contracts.findActiveForLock(
        scope,
        member.id,
        'share',
        false,
      );
      throw new ForbiddenException(
        `Only the ${contractRoleLabel(required.role, Boolean(contract?.parentContractId))} can ${what}.`,
      );
    }
    return { member, party, role: required.role };
  }

  private async requireSecondApprover(
    context: IVariationWorkflowContext,
    scope: Scope,
    caller: VariationCaller,
  ): Promise<Actor> {
    const member = await context.memberships.findActiveForUpdate(
      scope,
      caller.userId,
    );
    const party = await context.parties.findOwnForShare(scope);
    if (
      !member ||
      member.companyRole !== ECompanyRole.COMPANY_ADMIN ||
      party?.partyType !== EPartyType.AWARDING
    ) {
      throw new ForbiddenException(
        'Only a Company Administrator of the client company can give the second approval.',
      );
    }
    return { member, party, role: COMPANY_ADMIN_ROLE };
  }

  /** Nobody decides on a variation they submitted, whatever company they act for. */
  private async assertNotSubmitter(
    context: IVariationWorkflowContext,
    caller: VariationCaller,
    variation: ContractVariation,
  ): Promise<void> {
    const ids = [variation.submittedById, variation.createdById].filter(
      (id): id is string => Boolean(id),
    );
    for (const id of ids) {
      if ((await context.memberships.userIdOf(id)) === caller.userId) {
        throw new ForbiddenException(
          'You can’t decide on a variation you raised.',
        );
      }
    }
  }

  // --- Locks and checks ------------------------------------------------------------

  private async lockContract(
    context: IVariationWorkflowContext,
    scope: Scope,
    actor: Actor,
    mode: 'share' | 'update',
    oversight = false,
  ): Promise<Contract> {
    const contract = await context.contracts.findActiveForLock(
      scope,
      actor.member.id,
      mode,
      oversight,
    );
    if (!contract) {
      throw new ConflictException(
        'This contract is archived; its variations can’t change.',
      );
    }
    return contract;
  }

  /** The raising party's own variation, locked. Another party's is "not found". */
  private async lockOwn(
    context: IVariationWorkflowContext,
    scope: Scope,
    actor: Actor,
    variationId: string,
  ): Promise<ContractVariation> {
    const variation = await context.variations.findForUpdate(
      scope,
      variationId,
    );
    if (!variation || variation.raisedByPartyId !== actor.party.id) {
      throw new NotFoundException('Variation was not found.');
    }
    return variation;
  }

  /** A submitted (never a draft) variation, locked, for the client. */
  private async lockSubmitted(
    context: IVariationWorkflowContext,
    scope: Scope,
    variationId: string,
  ): Promise<ContractVariation> {
    const variation = await context.variations.findForUpdate(
      scope,
      variationId,
    );
    if (!variation || variation.status === EContractVariationStatus.DRAFT) {
      throw new NotFoundException('Variation was not found.');
    }
    return variation;
  }

  private async requireApproved(
    context: IVariationWorkflowContext,
    scope: Scope,
    variationId: string,
  ): Promise<void> {
    if (!(await context.variations.findApproved(scope, variationId))) {
      throw new BadRequestException(
        'A variation can only amend an approved variation of this contract.',
      );
    }
  }

  private async requireEvidence(
    context: IVariationWorkflowContext,
    scope: Scope,
    variationId: string,
  ): Promise<void> {
    if ((await context.evidence.countForVariation(scope, variationId)) === 0) {
      throw new BadRequestException(
        'Attach at least one supporting document before submitting the variation.',
      );
    }
  }

  private async assertImpacts(
    context: IVariationWorkflowContext,
    scope: Scope,
    stageIds: string[],
    milestoneIds: string[],
  ): Promise<void> {
    const [stages, milestones] = await Promise.all([
      context.stages.findByIds(scope, stageIds),
      context.milestones.findByIds(scope, milestoneIds),
    ]);
    if (stages.length !== stageIds.length) {
      throw new BadRequestException(
        'Affected stages must be stages of this contract.',
      );
    }
    if (milestones.length !== milestoneIds.length) {
      throw new BadRequestException(
        'Affected milestones must be milestones of this contract.',
      );
    }
  }

  /**
   * Each supporting document must be this contract's, uploaded by the
   * raising company, shared with every party, readable in the Project
   * workspace, and have an available version, which is kept.
   */
  private async resolveEvidence(
    context: IVariationWorkflowContext,
    scope: Scope,
    actor: Actor,
    references: ReadonlyArray<{ documentId: string; caption?: string | null }>,
  ): Promise<
    Array<{
      documentId: string;
      documentVersionId: string;
      caption: string | null;
    }>
  > {
    const ids = references.map(({ documentId }) => documentId);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException(
        'Each supporting document can be attached once.',
      );
    }
    if (!ids.length) return [];
    const candidates = new Map(
      (await context.documents.findEvidenceCandidates(scope, ids)).map((c) => [
        c.documentId,
        c,
      ]),
    );
    return references.map((reference) => {
      const candidate = candidates.get(reference.documentId);
      if (!candidate || candidate.ownerCompanyId !== actor.member.companyId) {
        throw new BadRequestException(
          'Supporting documents must be documents your company uploaded to this contract.',
        );
      }
      if (candidate.visibility !== EDocumentVisibility.PUBLIC) {
        throw new BadRequestException(
          `“${candidate.title}” is visible to your company only; share it with all parties so the client can review it.`,
        );
      }
      if (!EVIDENCE_CATEGORIES.includes(candidate.category)) {
        throw new BadRequestException(
          `“${candidate.title}” belongs to another workspace; use a contract, certificate, report or other document.`,
        );
      }
      if (!candidate.currentVersionId) {
        throw new BadRequestException(
          `“${candidate.title}” has no finished upload yet.`,
        );
      }
      return {
        documentId: candidate.documentId,
        documentVersionId: candidate.currentVersionId,
        caption: reference.caption?.trim() || null,
      };
    });
  }

  /** The threshold over every approved and open variation, now. */
  private async threshold(
    context: IVariationWorkflowContext,
    scope: Scope,
    variation: ContractVariation,
    now: Date,
    calculatedOn: IVariationThresholdSnapshot['calculatedOn'],
  ): Promise<IVariationThresholdSnapshot> {
    const [approved, open] = await Promise.all([
      context.variations.listApproved(scope),
      context.variations.listOpen(scope),
    ]);
    return calculateThreshold({
      originalValueMinor: variation.originalValueMinor,
      proposal: variation,
      approved,
      pending: open,
      now,
      calculatedOn,
    });
  }

  /** What the variation proposes, for its history. */
  private async currentContent(
    context: IVariationWorkflowContext,
    scope: Scope,
    variation: ContractVariation,
  ) {
    const [impacts, evidence] = await Promise.all([
      context.impacts.listForVariation(scope, variation.id),
      context.evidence.listForVariation(scope, variation.id),
    ]);
    return contentOf(
      variation,
      impacts.flatMap(({ contractStageId }) =>
        contractStageId ? [contractStageId] : [],
      ),
      impacts.flatMap(({ milestoneId }) => (milestoneId ? [milestoneId] : [])),
      evidence.map(({ documentId, documentVersionId, caption }) => ({
        documentId,
        documentVersionId,
        caption,
      })),
    );
  }

  // --- Reads ---------------------------------------------------------------------

  private async page(
    scope: Scope,
    visibility: IVariationVisibility,
    query: ContractVariationListQuery & IPageQuery,
  ): Promise<IPaginatedResponse<ContractVariationResponse>> {
    const page = await this.reader.listVariations(
      scope,
      visibility,
      {
        status: query.status,
        category: query.category,
        search: query.search,
        sort: query.sort,
      },
      { skip: pageOffset(query), take: query.limit },
    );
    const impacts = await this.reader.impacts(
      scope,
      page.items.map(({ id }) => id),
    );
    return toPaginatedResponse(
      {
        items: page.items.map((variation) =>
          toContractVariationResponse(variation, impacts),
        ),
        total: page.total,
      },
      query,
    );
  }

  private async requireVisible(
    scope: Scope,
    visibility: IVariationVisibility,
    variationId: string,
  ): Promise<ContractVariation> {
    const variation = await this.reader.findVariation(
      scope,
      visibility,
      variationId,
    );
    if (!variation) throw new NotFoundException('Variation was not found.');
    return variation;
  }

  private async detail(
    scope: Scope,
    visibility: IVariationVisibility,
    variationId: string,
  ): Promise<ContractVariationDetail> {
    const variation = await this.requireVisible(scope, visibility, variationId);
    const open = (await this.reader.openVariations(scope)).filter(
      ({ id }) => id !== variation.id,
    );
    const [impacts, evidence, approvals, related] = await Promise.all([
      this.reader.impacts(scope, [variation.id, ...open.map(({ id }) => id)]),
      this.reader.evidence(scope, variation.id),
      this.reader.approvals(scope, variation.id),
      variation.supersedesVariationId
        ? this.reader.findByIds(scope, [variation.supersedesVariationId])
        : Promise.resolve([]),
    ]);
    const base = toContractVariationResponse(variation, impacts);
    return {
      ...base,
      evidence: evidence.map(toVariationEvidenceResponse),
      approvals: approvals.map(toVariationApprovalResponse),
      threshold: toVariationThresholdResponse(variation.thresholdSnapshot),
      overlaps: overlapsOf(base, open, impacts),
      supersedes: related[0]
        ? {
            id: related[0].id,
            referenceNumber: related[0].referenceNumber,
            title: related[0].title,
          }
        : null,
    };
  }

  // --- Records -----------------------------------------------------------------

  private recordHistory(
    context: IVariationWorkflowContext,
    scope: Scope,
    actor: Actor,
    variation: ContractVariation,
    entry: {
      action: EVariationHistoryAction;
      fromStatus: EContractVariationStatus | null;
      toStatus: EContractVariationStatus | null;
      reason?: string | null;
      before?: Record<string, unknown> | null;
      after?: Record<string, unknown> | null;
      metadata?: Record<string, unknown>;
      occurredAt: Date;
    },
  ): Promise<void> {
    return context.history.append(scope, {
      variationId: variation.id,
      action: entry.action,
      fromStatus: entry.fromStatus,
      toStatus: entry.toStatus,
      actorCompanyUserId: actor.member.id,
      actorCompanyId: actor.member.companyId,
      actorRole: actor.role,
      reason: entry.reason ?? null,
      before: entry.before ?? null,
      after: entry.after ?? null,
      metadata: entry.metadata ?? {},
      occurredAt: entry.occurredAt,
    });
  }

  private recordActivity(
    context: IVariationWorkflowContext,
    scope: Scope,
    actor: Actor,
    variation: ContractVariation,
    entry: Omit<
      ActivityEntryInput,
      | 'contractId'
      | 'companyId'
      | 'actorUserId'
      | 'workspace'
      | 'entityType'
      | 'entityId'
    > & { entityType?: string; entityId?: string },
  ): Promise<void> {
    return context.activity.record(scope, {
      ...entry,
      entityType: entry.entityType ?? 'contract_variation',
      entityId: entry.entityId ?? variation.id,
      contractId: scope.contractId,
      companyId: actor.member.companyId,
      actorUserId: actor.member.id,
      workspace: 'project',
    });
  }
}

/** The second approver sees submitted variations that need their approval. */
const SECOND_APPROVER_VISIBILITY: IVariationVisibility = {
  viewerPartyId: null,
  secondApprovalOnly: true,
};

/** Raising, changing and deciding need an active contract. */
function assertActive(contract: Contract, what: string): void {
  if (contract.status !== EContractStatus.ACTIVE) {
    throw new ConflictException(
      `A variation can only be ${what} while the contract is active; it is ${contract.status.replace(/_/g, ' ')}.`,
    );
  }
}

function unique(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}

function contentOf(
  variation: ContractVariation,
  affectedStageIds: string[],
  affectedMilestoneIds: string[],
  evidence: Array<{
    documentId: string;
    documentVersionId: string;
    caption: string | null;
  }>,
) {
  return {
    title: variation.title,
    description: variation.description,
    justification: variation.justification,
    category: variation.category,
    amountDeltaMinor: variation.amountDeltaMinor.toString(),
    timeAdjustmentDays: variation.timeAdjustmentDays,
    scopeImpact: variation.scopeImpact ?? null,
    scheduleImpact: variation.scheduleImpact ?? null,
    supersedesVariationId: variation.supersedesVariationId ?? null,
    affectedStageIds: [...affectedStageIds].sort(),
    affectedMilestoneIds: [...affectedMilestoneIds].sort(),
    evidence,
  };
}

function diff(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): { before: Record<string, unknown>; after: Record<string, unknown> } | null {
  const changed = Object.keys(after).filter(
    (key) =>
      JSON.stringify(before[key] ?? null) !==
      JSON.stringify(after[key] ?? null),
  );
  if (!changed.length) return null;
  return {
    before: Object.fromEntries(
      changed.map((key) => [key, before[key] ?? null]),
    ),
    after: Object.fromEntries(changed.map((key) => [key, after[key] ?? null])),
  };
}

/** Other open variations naming one of the same stages or milestones (D-07). */
function overlapsOf(
  variation: ContractVariationResponse,
  open: ContractVariation[],
  impacts: Parameters<typeof toContractVariationResponse>[1],
): ContractVariationOverlap[] {
  const stages = new Set(variation.affectedStageIds);
  const milestones = new Set(variation.affectedMilestoneIds);
  return open.flatMap((other) => {
    const response = toContractVariationResponse(other, impacts);
    const sharedStageIds = response.affectedStageIds.filter((id) =>
      stages.has(id),
    );
    const sharedMilestoneIds = response.affectedMilestoneIds.filter((id) =>
      milestones.has(id),
    );
    if (!sharedStageIds.length && !sharedMilestoneIds.length) return [];
    return [
      {
        variationId: other.id,
        referenceNumber: other.referenceNumber,
        title: other.title,
        status: other.status,
        sharedStageIds,
        sharedMilestoneIds,
      },
    ];
  });
}
