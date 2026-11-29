import type {
  ContractRole,
  ContractVariationListQuery,
} from '@contractflow/contracts-schema';
import type { ActivityEntryInput } from '../../../common/application/activity-entry';
import type { IUnitOfWork } from '../../../common/application/unit-of-work.interface';
import type { IContractCompanyScope } from '../../../common/database/repositories/contract-scope.interface';
import type { ContractParty } from '../../contract/entities/contract-party.entity';
import type { Contract } from '../../contract/entities/contract.entity';
import type { CompanyUser } from '../../identity/entities/company-user.entity';
import type { ContractStage } from '../entities/contract-stage.entity';
import type {
  ContractVariationApproval,
  ContractVariationEvidence,
  ContractVariationHistory,
  ContractVariationImpact,
} from '../entities/contract-variation-records.entity';
import type { ContractVariation } from '../entities/contract-variation.entity';
import type { Milestone } from '../entities/milestone.entity';
import type { IVariationEvidenceRecord } from '../repositories/contract-variation-records.repositories';
import type { IVariationVisibility } from '../repositories/contract-variation.repository';
import type { IEvidenceCandidate } from './milestone-workflow-persistence.interface';

export const VARIATION_WORKFLOW_UNIT_OF_WORK = Symbol(
  'VARIATION_WORKFLOW_UNIT_OF_WORK',
);
export const VARIATION_WORKFLOW_READER = Symbol('VARIATION_WORKFLOW_READER');

/**
 * Every operation takes the scope `ContractAccessService` returned: the
 * contract, and the caller's company, which must be a party to it.
 */
type Scope = IContractCompanyScope;

/**
 * The operations of one variation transaction, implemented by the module
 * repositories, all bound to that transaction.
 */
export interface IVariationWorkflowContext {
  memberships: {
    /** The caller's active membership, locked so it can't end mid-operation. */
    findActiveForUpdate(
      scope: Scope,
      userId: string,
    ): Promise<CompanyUser | null>;
    /** The person (`app_user.id`) behind a membership of any company. */
    userIdOf(companyUserId: string): Promise<string | null>;
  };
  parties: {
    /** The scope company's party on the contract, share-locked. */
    findOwnForShare(scope: Scope): Promise<ContractParty | null>;
  };
  roleAssignments: {
    hasActiveRoleForShare(
      scope: Scope,
      companyUserId: string,
      contractPartyId: string,
      role: ContractRole,
    ): Promise<boolean>;
  };
  contracts: {
    /**
     * The unarchived contract, locked: `update` serializes threshold
     * decisions and value recalculation. `oversight` admits a Company
     * Administrator without a role (second approval only).
     */
    findActiveForLock(
      scope: Scope,
      companyUserId: string,
      mode: 'share' | 'update',
      oversight: boolean,
    ): Promise<Contract | null>;
    /** Writes the derived current value and revised end date. */
    updateVariedTerms(
      scope: Scope,
      changes: { currentValueMinor?: string; revisedEndDate?: string | null },
    ): Promise<void>;
  };
  variations: {
    findForUpdate(
      scope: Scope,
      variationId: string,
    ): Promise<ContractVariation | null>;
    nextSequence(scope: Scope): Promise<number>;
    append(
      scope: Scope,
      data: Partial<ContractVariation>,
    ): Promise<ContractVariation>;
    update(
      scope: Scope,
      variationId: string,
      changes: Partial<ContractVariation>,
    ): Promise<ContractVariation>;
    listApproved(scope: Scope): Promise<ContractVariation[]>;
    listOpen(scope: Scope): Promise<ContractVariation[]>;
    findApproved(
      scope: Scope,
      variationId: string,
    ): Promise<ContractVariation | null>;
  };
  stages: {
    findByIds(scope: Scope, ids: string[]): Promise<ContractStage[]>;
  };
  milestones: {
    findByIds(scope: Scope, ids: string[]): Promise<Milestone[]>;
  };
  impacts: {
    replace(
      scope: Scope,
      variationId: string,
      stageIds: string[],
      milestoneIds: string[],
    ): Promise<void>;
    listForVariation(
      scope: Scope,
      variationId: string,
    ): Promise<ContractVariationImpact[]>;
  };
  evidence: {
    replace(
      scope: Scope,
      variationId: string,
      rows: Array<{
        documentId: string;
        documentVersionId: string;
        caption: string | null;
      }>,
    ): Promise<void>;
    countForVariation(scope: Scope, variationId: string): Promise<number>;
    listForVariation(
      scope: Scope,
      variationId: string,
    ): Promise<ContractVariationEvidence[]>;
  };
  documents: {
    /** The contract's documents the scope company can see, share-locked. */
    findEvidenceCandidates(
      scope: Scope,
      documentIds: string[],
    ): Promise<IEvidenceCandidate[]>;
  };
  approvals: {
    append(
      scope: Scope,
      data: Partial<ContractVariationApproval>,
    ): Promise<ContractVariationApproval>;
    listForVariation(
      scope: Scope,
      variationId: string,
    ): Promise<ContractVariationApproval[]>;
  };
  /** Append-only variation history, written with the change it records. */
  history: {
    append(
      scope: Scope,
      data: Partial<ContractVariationHistory>,
    ): Promise<void>;
  };
  activity: {
    record(scope: Scope, entry: ActivityEntryInput): Promise<void>;
  };
}

export type IVariationWorkflowUnitOfWork =
  IUnitOfWork<IVariationWorkflowContext>;

/** Reads outside a transaction, within an authorized scope. */
export interface IVariationWorkflowReader {
  /** The scope company's party id on the contract, or null. */
  ownPartyId(scope: Scope): Promise<string | null>;
  listVariations(
    scope: Scope,
    visibility: IVariationVisibility,
    filters: ContractVariationListQuery,
    page: { skip: number; take: number },
  ): Promise<{ items: ContractVariation[]; total: number }>;
  findVariation(
    scope: Scope,
    visibility: IVariationVisibility,
    variationId: string,
  ): Promise<ContractVariation | null>;
  impacts(
    scope: Scope,
    variationIds: string[],
  ): Promise<ContractVariationImpact[]>;
  evidence(
    scope: Scope,
    variationId: string,
  ): Promise<IVariationEvidenceRecord[]>;
  approvals(
    scope: Scope,
    variationId: string,
  ): Promise<ContractVariationApproval[]>;
  history(
    scope: Scope,
    variationId: string,
  ): Promise<ContractVariationHistory[]>;
  /** Submitted variations that aren't final yet. */
  openVariations(scope: Scope): Promise<ContractVariation[]>;
  approvedVariations(scope: Scope): Promise<ContractVariation[]>;
  findByIds(scope: Scope, ids: string[]): Promise<ContractVariation[]>;
  /** The contract's value and dates, for a reader of its variations. */
  contractTerms(scope: Scope): Promise<{
    currencyCode: Contract['currencyCode'];
    originalValueMinor: string;
    currentValueMinor: string;
    endDate: string;
    revisedEndDate: string | null;
  } | null>;
}
