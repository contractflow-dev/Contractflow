import type { EntityManager } from 'typeorm';
import { buildActivityEntry } from '../../../common/application/activity-entry';
import type { ITransactionContextFactory } from '../../../common/database/transaction-context.factory.interface';
import { toDateOnly } from '../../../common/dto/response-values';
import { ContractParty } from '../../contract/entities/contract-party.entity';
import { ContractRoleAssignment } from '../../contract/entities/contract-role-assignment.entity';
import { Contract } from '../../contract/entities/contract.entity';
import { ContractPartyRepository } from '../../contract/repositories/contract-party.repository';
import { ContractRoleAssignmentRepository } from '../../contract/repositories/contract-role-assignment.repository';
import { ContractRepository } from '../../contract/repositories/contract.repository';
import { ActivityLog } from '../../cross-cutting/entities/activity-log.entity';
import { Document } from '../../cross-cutting/entities/document.entity';
import { ActivityLogRepository } from '../../cross-cutting/repositories/activity-log.repository';
import { DocumentRepository } from '../../cross-cutting/repositories/document.repository';
import { CompanyUser } from '../../identity/entities/company-user.entity';
import { CompanyUserRepository } from '../../identity/repositories/company-user.respository';
import { ContractStage } from '../entities/contract-stage.entity';
import {
  ContractVariationApproval,
  ContractVariationEvidence,
  ContractVariationHistory,
  ContractVariationImpact,
} from '../entities/contract-variation-records.entity';
import { ContractVariation } from '../entities/contract-variation.entity';
import { Milestone } from '../entities/milestone.entity';
import type {
  IVariationWorkflowContext,
  IVariationWorkflowReader,
} from '../interface/variation-workflow-persistence.interface';
import { ContractStageRepository } from './contract-stage.repository';
import {
  ContractVariationApprovalRepository,
  ContractVariationEvidenceRepository,
  ContractVariationHistoryRepository,
  ContractVariationImpactRepository,
} from './contract-variation-records.repositories';
import { ContractVariationRepository } from './contract-variation.repository';
import { MilestoneRepository } from './milestone.repository';

/**
 * The module repositories the variation port uses, all built on one
 * EntityManager: within a Unit of Work they share its transaction.
 */
function repositoriesFor(manager: EntityManager) {
  return {
    memberships: new CompanyUserRepository(manager.getRepository(CompanyUser)),
    parties: new ContractPartyRepository(manager.getRepository(ContractParty)),
    roleAssignments: new ContractRoleAssignmentRepository(
      manager.getRepository(ContractRoleAssignment),
    ),
    contracts: new ContractRepository(manager.getRepository(Contract)),
    documents: new DocumentRepository(manager.getRepository(Document)),
    activity: new ActivityLogRepository(manager.getRepository(ActivityLog)),
    stages: new ContractStageRepository(manager.getRepository(ContractStage)),
    milestones: new MilestoneRepository(manager.getRepository(Milestone)),
    variations: new ContractVariationRepository(
      manager.getRepository(ContractVariation),
    ),
    impacts: new ContractVariationImpactRepository(
      manager.getRepository(ContractVariationImpact),
    ),
    evidence: new ContractVariationEvidenceRepository(
      manager.getRepository(ContractVariationEvidence),
    ),
    approvals: new ContractVariationApprovalRepository(
      manager.getRepository(ContractVariationApproval),
    ),
    history: new ContractVariationHistoryRepository(
      manager.getRepository(ContractVariationHistory),
    ),
  };
}

/** The variation persistence port, on the module repositories. */
export class TypeOrmVariationWorkflowContext implements IVariationWorkflowContext {
  readonly memberships: IVariationWorkflowContext['memberships'];
  readonly parties: IVariationWorkflowContext['parties'];
  readonly roleAssignments: IVariationWorkflowContext['roleAssignments'];
  readonly contracts: IVariationWorkflowContext['contracts'];
  readonly variations: IVariationWorkflowContext['variations'];
  readonly stages: IVariationWorkflowContext['stages'];
  readonly milestones: IVariationWorkflowContext['milestones'];
  readonly impacts: IVariationWorkflowContext['impacts'];
  readonly evidence: IVariationWorkflowContext['evidence'];
  readonly documents: IVariationWorkflowContext['documents'];
  readonly approvals: IVariationWorkflowContext['approvals'];
  readonly history: IVariationWorkflowContext['history'];
  readonly activity: IVariationWorkflowContext['activity'];

  constructor(manager: EntityManager) {
    const r = repositoriesFor(manager);

    this.memberships = {
      findActiveForUpdate: (scope, userId) =>
        r.memberships.findActiveMemberForUpdate(
          { companyId: scope.companyId },
          userId,
        ),
      userIdOf: async (companyUserId) =>
        (
          await manager.getRepository(CompanyUser).findOne({
            where: { id: companyUserId },
            select: { id: true, userId: true },
          })
        )?.userId ?? null,
    };
    this.parties = {
      findOwnForShare: (scope) =>
        r.parties.findByCompanyForShare(scope, scope.companyId),
    };
    this.roleAssignments = {
      hasActiveRoleForShare: (scope, companyUserId, contractPartyId, role) =>
        r.roleAssignments.hasActiveRoleForShare(
          { companyId: scope.companyId },
          companyUserId,
          contractPartyId,
          role,
        ),
    };
    this.contracts = {
      findActiveForLock: (scope, companyUserId, mode, oversight) =>
        r.contracts.findActiveForLock(
          {
            companyId: scope.companyId,
            companyUserId,
            includeCompanyAdminOversight: oversight,
          },
          scope.contractId,
          mode,
        ),
      updateVariedTerms: async (scope, changes) => {
        const values: Partial<Record<keyof Contract, unknown>> = {};
        if (changes.currentValueMinor !== undefined) {
          values.currentValueMinor = changes.currentValueMinor;
        }
        if (changes.revisedEndDate !== undefined) {
          values.revisedEndDate = changes.revisedEndDate;
        }
        if (!Object.keys(values).length) return;
        // Only a contract the caller already locked through the scope.
        await manager
          .getRepository(Contract)
          .update({ id: scope.contractId }, values as Partial<Contract>);
      },
    };
    this.variations = {
      findForUpdate: (scope, id) => r.variations.findForUpdate(scope, id),
      nextSequence: (scope) => r.variations.nextSequence(scope),
      append: (scope, data) => r.variations.append(scope, data),
      update: (scope, id, changes) => r.variations.update(scope, id, changes),
      listApproved: (scope) => r.variations.listApproved(scope),
      listOpen: (scope) => r.variations.listOpen(scope),
      findApproved: (scope, id) => r.variations.findApproved(scope, id),
    };
    this.stages = {
      findByIds: (scope, ids) =>
        ids.length ? r.stages.findByIds(scope, ids) : Promise.resolve([]),
    };
    this.milestones = {
      findByIds: (scope, ids) =>
        ids.length ? r.milestones.findByIds(scope, ids) : Promise.resolve([]),
    };
    this.impacts = {
      replace: (scope, id, stageIds, milestoneIds) =>
        r.impacts.replace(scope, id, stageIds, milestoneIds),
      listForVariation: (scope, id) => r.impacts.listForVariations(scope, [id]),
    };
    this.evidence = {
      replace: (scope, id, rows) => r.evidence.replace(scope, id, rows),
      countForVariation: (scope, id) => r.evidence.countForVariation(scope, id),
      listForVariation: (scope, id) =>
        r.evidence.findAll(scope, {
          where: { variationId: id },
          order: { position: 'ASC' },
        }),
    };
    this.documents = {
      findEvidenceCandidates: async (scope, documentIds) => {
        const documents = await r.documents.findManyVisibleInContractForShare(
          scope,
          documentIds,
        );
        const versions = await r.documents.latestAvailableVersions(
          documents.map(({ id }) => id),
        );
        return documents.map((document) => ({
          documentId: document.id,
          ownerCompanyId: document.ownerCompanyId,
          category: document.category,
          visibility: document.visibility,
          title: document.title,
          currentVersionId: versions.get(document.id)?.id ?? null,
        }));
      },
    };
    this.approvals = {
      append: (scope, data) => r.approvals.append(scope, data),
      listForVariation: (scope, id) => r.approvals.listForVariation(scope, id),
    };
    this.history = {
      append: async (scope, data) => {
        await r.history.append(scope, data);
      },
    };
    this.activity = {
      record: async (scope, entry) => {
        await r.activity.append(scope, buildActivityEntry(entry));
      },
    };
  }
}

export class VariationWorkflowContextFactory implements ITransactionContextFactory<IVariationWorkflowContext> {
  create(manager: EntityManager): IVariationWorkflowContext {
    return new TypeOrmVariationWorkflowContext(manager);
  }
}

/** Reads for the variation API, on the module repositories. */
export class TypeOrmVariationWorkflowReader implements IVariationWorkflowReader {
  private readonly r: ReturnType<typeof repositoriesFor>;

  constructor(private readonly manager: EntityManager) {
    this.r = repositoriesFor(manager);
  }

  ownPartyId: IVariationWorkflowReader['ownPartyId'] = async (scope) =>
    (
      await this.manager.getRepository(ContractParty).findOne({
        where: { contractId: scope.contractId, companyId: scope.companyId },
        select: { id: true },
      })
    )?.id ?? null;

  listVariations: IVariationWorkflowReader['listVariations'] = (
    scope,
    visibility,
    filters,
    page,
  ) => this.r.variations.findVisiblePage(scope, visibility, filters, page);

  findVariation: IVariationWorkflowReader['findVariation'] = (
    scope,
    visibility,
    id,
  ) => this.r.variations.findVisible(scope, visibility, id);

  impacts: IVariationWorkflowReader['impacts'] = (scope, ids) =>
    this.r.impacts.listForVariations(scope, ids);

  evidence: IVariationWorkflowReader['evidence'] = (scope, id) =>
    this.r.evidence.listWithFiles(scope, id);

  approvals: IVariationWorkflowReader['approvals'] = (scope, id) =>
    this.r.approvals.listForVariation(scope, id);

  history: IVariationWorkflowReader['history'] = (scope, id) =>
    this.r.history.listForVariation(scope, id);

  openVariations: IVariationWorkflowReader['openVariations'] = (scope) =>
    this.r.variations.listOpen(scope);

  approvedVariations: IVariationWorkflowReader['approvedVariations'] = (
    scope,
  ) => this.r.variations.listApproved(scope);

  findByIds: IVariationWorkflowReader['findByIds'] = (scope, ids) =>
    this.r.variations.findByIdsInContract(scope, ids);

  contractTerms: IVariationWorkflowReader['contractTerms'] = async (scope) => {
    // The caller already authorized the contract; the party check keeps the
    // read within a contract the scope company is party to.
    const contract = await this.manager
      .getRepository(Contract)
      .createQueryBuilder('contract')
      .where('contract.id = :contractId', { contractId: scope.contractId })
      .andWhere(
        'EXISTS (SELECT 1 FROM "contract_party" "party" WHERE "party"."contract_id" = "contract"."id" AND "party"."company_id" = :companyId)',
        { companyId: scope.companyId },
      )
      .getOne();
    if (!contract) return null;
    return {
      currencyCode: contract.currencyCode,
      originalValueMinor: contract.originalValueMinor,
      currentValueMinor: contract.currentValueMinor,
      endDate: toDateOnly(contract.endDate),
      revisedEndDate: contract.revisedEndDate
        ? toDateOnly(contract.revisedEndDate)
        : null,
    };
  };
}
