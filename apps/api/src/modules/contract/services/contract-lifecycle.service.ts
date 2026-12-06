import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import {
  errorMessage,
  sendAfterCommit,
} from '../../../common/application/send-after-commit';
import {
  contractRoleLabel,
  ECompanyRole,
  EClientContractRole,
  EContractorContractRole,
  type ContractRole,
  EContractStatus,
  EFromStatus,
  EPartyType,
  EToStatus,
  ELifecycleStageCode,
  EStageHistoryEvent,
  EStatus,
  minorAmountToBigInt,
} from '@contractflow/contracts-schema';
import type { ContractStage } from '../../delivery/entities/contract-stage.entity';
import type { LifecycleTemplateStage } from '../../delivery/entities/lifecycle-template-stage.entity';
import {
  dayInTimeZone,
  FULL_BPS,
} from '../../delivery/services/milestone-workflow.rules';
import type {
  ContractDeletionImpact,
  ContractLifecyclePermissions,
  ContractSite as ContractSiteResponse,
  ContractWorkspaceRemovalImpact,
  IncomingContractInvitation,
} from '@contractflow/contracts-schema';
import type {
  ContractPartyInvitationPreviewResponse,
  ContractPartyInvitationResponse,
  CreateContractPartyInvitationRequestDto,
} from '../dto/contract-party-invitation.dto';
import type { CreateContractRequestDto } from '../dto/create-contract-request.dto';
import type { RecordContractSignatoryRequestDto } from '../dto/record-contract-signatory-request.dto';
import type {
  CreateContractSiteRequestDto,
  UpdateContractSiteRequestDto,
} from '../dto/contract-site-request.dto';
import type { ContractSite } from '../../site-operations/entities/contract-site.entity';
import type { UpdateContractRequestDto } from '../dto/update-contract-request.dto';
import type { UpdateContractWorkspacesRequestDto } from '../dto/update-contract-workspaces-request.dto';
import type {
  ContractTransition,
  TransitionContractRequestDto,
} from '../dto/transition-contract-request.dto';
import type { Contract } from '../entities/contract.entity';
import type { ContractParty } from '../entities/contract-party.entity';
import type { ContractPartyInvitation } from '../entities/contract-party-invitation.entity';
import type { CompanyUser } from '../../identity/entities/company-user.entity';
import {
  CONTRACT_LIFECYCLE_UNIT_OF_WORK,
  type IContractLifecycleContext,
  type IContractLifecycleUnitOfWork,
} from '../interfaces/contract-lifecycle-persistence.interface';
import { MailService } from '../../mail/mail.service';
import {
  resolveStateRegion,
  resolveStateRegionUpdate,
} from '../../../common/application/state-region';
import {
  WORKSPACE_ROLES,
  type AssignableContractWorkspace,
} from './contract-workspace';

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type RecordedContractSignatory = Pick<
  ContractParty,
  | 'id'
  | 'companyId'
  | 'partyType'
  | 'signatoryFirstName'
  | 'signatoryLastName'
  | 'signatoryTitle'
  | 'signedAt'
>;

/**
 * The contract status lifecycle. Practical completion opens the defects
 * liability period, in which only post-contract obligations are worked on
 * (decision D-12); a contract without one may complete directly.
 */
const transitionMap: Record<
  ContractTransition,
  { from: readonly EContractStatus[]; to: EContractStatus }
> = {
  activate: { from: [EContractStatus.DRAFT], to: EContractStatus.ACTIVE },
  hold: { from: [EContractStatus.ACTIVE], to: EContractStatus.SUSPENDED },
  resume: { from: [EContractStatus.SUSPENDED], to: EContractStatus.ACTIVE },
  practical_completion: {
    from: [EContractStatus.ACTIVE],
    to: EContractStatus.DEFECTS_LIABILITY,
  },
  complete: {
    from: [EContractStatus.ACTIVE, EContractStatus.DEFECTS_LIABILITY],
    to: EContractStatus.COMPLETED,
  },
};

const historyFromStatus: Record<EContractStatus, EFromStatus> = {
  [EContractStatus.DRAFT]: EFromStatus.DRAFT,
  [EContractStatus.ACTIVE]: EFromStatus.ACTIVE,
  [EContractStatus.SUSPENDED]: EFromStatus.SUSPENDED,
  [EContractStatus.DEFECTS_LIABILITY]: EFromStatus.DEFECTS_LIABILITY,
  [EContractStatus.COMPLETED]: EFromStatus.COMPLETED,
};

const historyToStatus: Record<EContractStatus, EToStatus> = {
  [EContractStatus.DRAFT]: EToStatus.DRAFT,
  [EContractStatus.ACTIVE]: EToStatus.ACTIVE,
  [EContractStatus.SUSPENDED]: EToStatus.SUSPENDED,
  [EContractStatus.DEFECTS_LIABILITY]: EToStatus.DEFECTS_LIABILITY,
  [EContractStatus.COMPLETED]: EToStatus.COMPLETED,
};

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Who may change a contract's status (decision D-5): the awarding party's
 * Client Project Manager. On a subcontract that is the main contractor's
 * lead. The awarded party has no status role; null says so.
 */
function statusRole(partyType: EPartyType): ContractRole | null {
  return partyType === EPartyType.AWARDING
    ? EClientContractRole.CLIENT_PROJECT_MANAGER
    : null;
}

/** Applicable, not cancelled stages: the ones progress counts. */
function countedStages(stages: readonly ContractStage[]): ContractStage[] {
  return stages.filter(
    (stage) => stage.isApplicable && stage.status !== EStatus.CANCELLED,
  );
}

@Injectable()
export class ContractLifecycleService {
  private readonly logger = new Logger(ContractLifecycleService.name);

  constructor(
    @Inject(CONTRACT_LIFECYCLE_UNIT_OF_WORK)
    private readonly unitOfWork: IContractLifecycleUnitOfWork,
    private readonly mail: MailService,
  ) {}

  async managementPermissions(
    userId: string,
    companyId: string,
    contractId: string,
  ): Promise<ContractLifecyclePermissions> {
    return this.unitOfWork.execute(async (context) => {
      const membership = await context.memberships.findActive(
        userId,
        companyId,
      );
      if (!membership) {
        throw new ForbiddenException('Active company membership is required.');
      }

      const party = await context.parties.find(contractId, companyId);
      if (!party) {
        throw new NotFoundException('Contract was not found.');
      }
      const contract =
        await context.contracts.findPermissionSnapshot(contractId);
      if (!contract) {
        throw new NotFoundException('Contract was not found.');
      }
      // Visibility first: a role on this party, or Company Administrator
      // oversight. A member who can't see the contract learns nothing more.
      if (
        membership.companyRole !== ECompanyRole.COMPANY_ADMIN &&
        !(await context.roleAssignments.hasAnyActiveAssignment({
          companyId,
          contractPartyId: party.id,
          companyUserId: membership.id,
        }))
      ) {
        throw new NotFoundException('Contract was not found.');
      }

      const isCreatorAdmin =
        membership.companyRole === ECompanyRole.COMPANY_ADMIN &&
        contract.createdByCompanyId === companyId;
      const authorizedRole = statusRole(party.partyType);
      const hasProjectLeadAssignment =
        !contract.deletedAt &&
        authorizedRole !== null &&
        (await context.roleAssignments.hasActiveAssignment({
          companyId,
          contractPartyId: party.id,
          companyUserId: membership.id,
          role: authorizedRole,
        }));

      // Who sends party invitations: on a main contract its creating
      // company's administrator; on a subcontract only the main contractor's
      // Contractor Project Lead on the main contract.
      const canInviteParties =
        !contract.deletedAt &&
        contract.createdByCompanyId === companyId &&
        (contract.parentContractId
          ? await this.holdsMainContractProjectLead(
              context,
              contract.parentContractId,
              companyId,
              membership.id,
            )
          : isCreatorAdmin);

      // Subcontracting a main contract is for the awarded party's
      // Contractor Project Lead, while the main contract is draft or active.
      const canCreateSubcontract =
        !contract.deletedAt &&
        !contract.parentContractId &&
        party.partyType === EPartyType.AWARDED &&
        (contract.status === EContractStatus.DRAFT ||
          contract.status === EContractStatus.ACTIVE) &&
        (await context.roleAssignments.hasActiveAssignment({
          companyId,
          contractPartyId: party.id,
          companyUserId: membership.id,
          role: EContractorContractRole.CONTRACTOR_PROJECT_LEAD,
        }));

      return {
        canManage: isCreatorAdmin && !contract.deletedAt,
        canTransition: hasProjectLeadAssignment,
        canRestore: isCreatorAdmin && Boolean(contract.deletedAt),
        canInviteParties,
        invitesSubcontractors: Boolean(contract.parentContractId),
        canCreateSubcontract,
      };
    });
  }

  async create(
    userId: string,
    companyId: string,
    dto: CreateContractRequestDto,
  ): Promise<Contract> {
    validateDateRange(
      dto.awardDate,
      dto.startDate,
      dto.endDate,
      dto.revisedEndDate,
    );
    // A new contract has no approved variations, so no revised end date (D-05).
    if (dto.revisedEndDate) {
      throw new BadRequestException(
        'A new contract has no revised end date; it is calculated from approved variations.',
      );
    }
    // The creating company is always the awarding party: a contractor can't
    // create a main contract without its client on the platform, and the
    // main contractor awards its subcontracts.
    if (dto.partyType !== undefined && dto.partyType !== EPartyType.AWARDING) {
      throw new BadRequestException(
        'The company creating a contract is its awarding party: a main contract is created by its client, a subcontract by the main contractor.',
      );
    }
    try {
      return await this.unitOfWork.execute(async (context) => {
        // A main contract is created by a Company Administrator. A
        // subcontract is created by the main contractor's Contractor Project
        // Lead on the main contract; administrator rights don't decide it.
        const actor = dto.parentContractId
          ? await this.requireSubcontractCreator(
              context,
              userId,
              companyId,
              dto.parentContractId,
            )
          : await this.requireCompanyAdmin(context, userId, companyId);

        // Every new contract starts from the published system lifecycle
        // (decisions D-2 and D-5); its stages are copied below.
        const lifecycle =
          await context.lifecycleTemplates.findPublishedSystemLifecycle();
        const createdAt = new Date();
        const savedContract = await context.contracts.create({
          referenceNumber: dto.referenceNumber.trim(),
          title: dto.title.trim(),
          description: dto.description?.trim() || null,
          contractType: dto.contractType,
          status: EContractStatus.DRAFT,
          parentContractId: dto.parentContractId ?? null,
          originalValueMinor: dto.originalValueMinor,
          currentValueMinor: dto.originalValueMinor,
          currencyCode: dto.currencyCode,
          retentionRateBps: dto.retentionRateBps,
          advancePaymentRateBps: dto.advancePaymentRateBps ?? null,
          paymentTermsDays: dto.paymentTermsDays,
          liquidatedDamagesPerDayMinor:
            dto.liquidatedDamagesPerDayMinor ?? null,
          awardDate: parseDate(dto.awardDate),
          startDate: parseDate(dto.startDate),
          endDate: parseDate(dto.endDate),
          revisedEndDate: dto.revisedEndDate
            ? parseDate(dto.revisedEndDate)
            : null,
          defectsLiabilityDays: dto.defectsLiabilityDays,
          timezone: dto.timezone,
          createdByCompanyId: companyId,
          lifecycleTemplateVersionId: lifecycle?.versionId ?? null,
          lifecycleInitialisedAt: lifecycle ? createdAt : null,
          deletedAt: null,
          deletedByCompanyUserId: null,
        });
        const ownParty = await context.parties.create({
          contractId: savedContract.id,
          companyId,
          partyType: EPartyType.AWARDING,
        });
        await context.workspaces.addMany(
          savedContract.id,
          dto.workspaces,
          actor.id,
        );
        if (lifecycle) {
          await this.copyLifecycleStages(
            context,
            savedContract,
            lifecycle.stages,
            actor,
            createdAt,
          );
        }
        const now = new Date();
        await context.statusHistory.record({
          contractId: savedContract.id,
          fromStatus: null,
          toStatus: EToStatus.DRAFT,
          reason: null,
          changedById: actor.id,
          changedAt: now,
        });
        if (savedContract.parentContractId) {
          // The creator leads the subcontract for the awarding contractor,
          // so they can open and run it without administrator rights.
          await context.roleAssignments.assign(
            {
              companyId,
              contractPartyId: ownParty.id,
              companyUserId: actor.id,
              role: EClientContractRole.CLIENT_PROJECT_MANAGER,
              assignedById: actor.id,
            },
            now,
          );
          await this.writeActivity(
            context,
            savedContract,
            actor,
            'contract.subcontract_created',
            `Created subcontract ${savedContract.referenceNumber}.`,
            {
              parentContractId: savedContract.parentContractId,
              assignedRole: EClientContractRole.CLIENT_PROJECT_MANAGER,
            },
            now,
          );
        }
        return savedContract;
      });
    } catch (error) {
      if (isUniqueReferenceConflict(error)) {
        throw new ConflictException(
          'A contract with this reference number already exists.',
        );
      }
      throw error;
    }
  }

  async update(
    userId: string,
    companyId: string,
    contractId: string,
    dto: UpdateContractRequestDto,
  ): Promise<Contract> {
    return this.unitOfWork.execute(async (context) => {
      const { contract } = await this.requireOwnedContract(
        context,
        userId,
        companyId,
        contractId,
      );
      const keys = Object.keys(dto);
      if (keys.length === 0) {
        throw new BadRequestException(
          'At least one contract field is required.',
        );
      }
      if (
        dto.originalValueMinor !== undefined &&
        contract.status !== EContractStatus.DRAFT &&
        // Compared exactly: amounts are 64-bit integers.
        minorAmountToBigInt(dto.originalValueMinor) !==
          minorAmountToBigInt(contract.originalValueMinor)
      ) {
        throw new ConflictException(
          'The original contract value cannot be changed after activation.',
        );
      }

      if (dto.title !== undefined) contract.title = dto.title.trim();
      if (dto.description !== undefined) {
        contract.description = dto.description?.trim() || null;
      }
      if (dto.contractType !== undefined) {
        contract.contractType = dto.contractType;
      }
      // The parent is set when a subcontract is created. Sending the same
      // value is harmless; a different one is refused, never ignored.
      if (
        dto.parentContractId !== undefined &&
        (dto.parentContractId ?? null) !== contract.parentContractId
      ) {
        throw new ConflictException(
          'A contract’s parent contract is set when it is created and cannot be changed.',
        );
      }
      if (dto.originalValueMinor !== undefined) {
        contract.originalValueMinor = dto.originalValueMinor;
        if (contract.status === EContractStatus.DRAFT) {
          contract.currentValueMinor = dto.originalValueMinor;
        }
      }
      if (dto.currencyCode !== undefined) {
        contract.currencyCode = dto.currencyCode;
      }
      if (dto.retentionRateBps !== undefined) {
        contract.retentionRateBps = dto.retentionRateBps;
      }
      if (dto.advancePaymentRateBps !== undefined) {
        contract.advancePaymentRateBps = dto.advancePaymentRateBps;
      }
      if (dto.paymentTermsDays !== undefined) {
        contract.paymentTermsDays = dto.paymentTermsDays;
      }
      if (dto.liquidatedDamagesPerDayMinor !== undefined) {
        contract.liquidatedDamagesPerDayMinor =
          dto.liquidatedDamagesPerDayMinor;
      }
      if (dto.awardDate !== undefined) {
        contract.awardDate = parseDate(dto.awardDate);
      }
      if (dto.startDate !== undefined) {
        contract.startDate = parseDate(dto.startDate);
      }
      if (dto.endDate !== undefined) {
        // The original end date is fixed once the contract is active; time
        // changes go through variations (decision D-05).
        if (
          contract.status !== EContractStatus.DRAFT &&
          dto.endDate.slice(0, 10) !== datePart(contract.endDate)
        ) {
          throw new ConflictException(
            'The original end date cannot be changed after activation; raise a time variation instead.',
          );
        }
        contract.endDate = parseDate(dto.endDate);
      }
      // The revised end date is derived from approved variations (D-05):
      // sending the current value is harmless, a different one is refused.
      if (
        dto.revisedEndDate !== undefined &&
        (dto.revisedEndDate?.slice(0, 10) || null) !==
          datePart(contract.revisedEndDate)
      ) {
        throw new BadRequestException(
          'The revised end date is calculated from approved variations and cannot be edited.',
        );
      }
      if (dto.defectsLiabilityDays !== undefined) {
        contract.defectsLiabilityDays = dto.defectsLiabilityDays;
      }
      if (dto.timezone !== undefined) contract.timezone = dto.timezone;
      validateDateRange(
        contract.awardDate,
        contract.startDate,
        contract.endDate,
        contract.revisedEndDate,
      );
      return context.contracts.save(contract);
    });
  }

  /**
   * Replaces the contract's workspaces with `dto.workspaces`. Kept for
   * existing clients; the single-workspace operations below avoid replacing
   * a set that another administrator changed meanwhile.
   */
  async updateWorkspaces(
    userId: string,
    companyId: string,
    contractId: string,
    dto: UpdateContractWorkspacesRequestDto,
  ): Promise<AssignableContractWorkspace[]> {
    return this.unitOfWork.execute(async (context) => {
      const { contract, actor } = await this.requireOwnedContract(
        context,
        userId,
        companyId,
        contractId,
      );
      const currentWorkspaces =
        await context.workspaces.listWorkspaces(contractId);
      const removed = currentWorkspaces.filter(
        (workspace) => !dto.workspaces.includes(workspace),
      );
      const added = dto.workspaces.filter(
        (workspace) => !currentWorkspaces.includes(workspace),
      );
      const now = new Date();

      for (const workspace of removed) {
        await this.removeWorkspaceLocked(
          context,
          contract,
          actor,
          workspace,
          now,
        );
      }
      if (added.length) {
        await this.addWorkspacesLocked(context, contract, actor, added, now);
      }
      return dto.workspaces;
    });
  }

  /**
   * Adds one workspace. Nobody gets access to it: that still takes an
   * explicit contract role assignment.
   */
  async addWorkspace(
    userId: string,
    companyId: string,
    contractId: string,
    workspace: AssignableContractWorkspace,
  ): Promise<AssignableContractWorkspace[]> {
    return this.unitOfWork.execute(async (context) => {
      const { contract, actor } = await this.requireOwnedContract(
        context,
        userId,
        companyId,
        contractId,
      );
      const current = await context.workspaces.listWorkspaces(contractId);
      if (current.includes(workspace)) {
        throw new ConflictException(
          'This workspace is already on the contract.',
        );
      }
      await this.addWorkspacesLocked(
        context,
        contract,
        actor,
        [workspace],
        new Date(),
      );
      return [...current, workspace];
    });
  }

  /**
   * Removes one workspace. Its role assignments and pending role invitations
   * are revoked, not deleted, so their history stays; records, documents and
   * conversations are kept. Adding the workspace again restores nobody's
   * access.
   */
  async removeWorkspace(
    userId: string,
    companyId: string,
    contractId: string,
    workspace: AssignableContractWorkspace,
  ): Promise<AssignableContractWorkspace[]> {
    return this.unitOfWork.execute(async (context) => {
      const { contract, actor } = await this.requireOwnedContract(
        context,
        userId,
        companyId,
        contractId,
      );
      const current = await context.workspaces.listWorkspaces(contractId);
      if (!current.includes(workspace)) {
        throw new NotFoundException('This workspace is not on the contract.');
      }
      await this.removeWorkspaceLocked(
        context,
        contract,
        actor,
        workspace,
        new Date(),
      );
      return current.filter((value) => value !== workspace);
    });
  }

  /** What removing a workspace would revoke, for the confirmation step. */
  async workspaceRemovalImpact(
    userId: string,
    companyId: string,
    contractId: string,
    workspace: AssignableContractWorkspace,
  ): Promise<ContractWorkspaceRemovalImpact> {
    return this.unitOfWork.execute(async (context) => {
      await this.requireOwnedContract(context, userId, companyId, contractId);
      const current = await context.workspaces.listWorkspaces(contractId);
      if (!current.includes(workspace)) {
        throw new NotFoundException('This workspace is not on the contract.');
      }
      const [roles, pendingRoleInvitationCount] = await Promise.all([
        context.roleAssignments.countActiveForWorkspaceRoles(
          contractId,
          WORKSPACE_ROLES[workspace],
        ),
        context.roleInvitations.countPendingForWorkspace(contractId, workspace),
      ]);
      return {
        workspace,
        activeRoleAssignmentCount: roles.assignments,
        workspaceAdminCount: roles.workspaceAdmins,
        pendingRoleInvitationCount,
      };
    });
  }

  private async addWorkspacesLocked(
    context: IContractLifecycleContext,
    contract: Contract,
    actor: CompanyUser,
    added: AssignableContractWorkspace[],
    now: Date,
  ): Promise<void> {
    await context.workspaces.addMany(contract.id, added, actor.id);
    await this.writeActivity(
      context,
      contract,
      actor,
      'contract.workspaces_added',
      added.length === 1
        ? `Added the ${added[0]} workspace to ${contract.referenceNumber}.`
        : `Added ${added.join(', ')} workspaces to ${contract.referenceNumber}.`,
      { added },
      now,
    );
  }

  /**
   * Revokes the workspace's roles and pending invitations for every party,
   * then removes it. The whole workspace goes, so no administrator is left
   * over a workspace that still exists.
   */
  private async removeWorkspaceLocked(
    context: IContractLifecycleContext,
    contract: Contract,
    actor: CompanyUser,
    workspace: AssignableContractWorkspace,
    now: Date,
  ): Promise<void> {
    const revokedRoleAssignments =
      await context.roleAssignments.revokeForWorkspaceRoles(
        contract.id,
        WORKSPACE_ROLES[workspace],
        actor.id,
        now,
      );
    const revokedRoleInvitations =
      await context.roleInvitations.revokePendingForWorkspace(
        contract.id,
        workspace,
        now,
      );
    await context.workspaces.remove(contract.id, workspace);
    await this.writeActivity(
      context,
      contract,
      actor,
      'contract.workspaces_removed',
      `Removed the ${workspace} workspace from ${contract.referenceNumber}.`,
      { removed: [workspace], revokedRoleAssignments, revokedRoleInvitations },
      now,
    );
  }

  async transition(
    userId: string,
    companyId: string,
    contractId: string,
    dto: TransitionContractRequestDto,
  ): Promise<Contract> {
    return this.unitOfWork.execute(async (context) => {
      const contract = await this.lockActiveContract(context, contractId);
      const actor = await this.requireTransitionActor(
        context,
        userId,
        companyId,
        contractId,
        contract.parentContractId !== null,
      );
      const transition = transitionMap[dto.transition];
      if (!transition.from.includes(contract.status)) {
        throw new ConflictException(
          `Cannot ${dto.transition} a contract in ${contract.status} status.`,
        );
      }
      const reason = dto.reason.trim();
      if (!reason) {
        throw new BadRequestException(
          'A reason is required for this transition.',
        );
      }

      const now = new Date();
      if (dto.transition === 'activate') {
        await this.prepareActivation(context, contract, actor, reason, now);
      }
      const from = contract.status;
      contract.status = transition.to;
      const saved = await context.contracts.save(contract);
      await context.statusHistory.record({
        contractId,
        fromStatus: historyFromStatus[from],
        toStatus: historyToStatus[transition.to],
        reason,
        changedById: actor.id,
        changedAt: now,
      });
      await this.writeActivity(
        context,
        saved,
        actor,
        'contract.status_transitioned',
        `Changed ${saved.referenceNumber} from ${from} to ${transition.to}.`,
        {
          fromStatus: from,
          toStatus: transition.to,
          reason,
        },
        now,
      );
      return saved;
    });
  }

  /**
   * Archives (soft-deletes) the contract: it leaves the register and every
   * contract view, and all access to it ends. Nothing is deleted: its parties,
   * workspaces, sites, records, documents, history and activity stay, and
   * revoked roles and invitations keep their history. `restore` brings it
   * back without restoring any access.
   */
  async archive(
    userId: string,
    companyId: string,
    contractId: string,
  ): Promise<void> {
    await this.unitOfWork.execute(async (context) => {
      const { contract, actor, party } = await this.requireOwnedContract(
        context,
        userId,
        companyId,
        contractId,
        true,
      );
      if (contract.deletedAt) {
        throw new ConflictException('This contract is already archived.');
      }
      const now = new Date();
      contract.deletedAt = now;
      contract.deletedByCompanyUserId = actor.id;
      await context.contracts.save(contract);
      const revokedRoleAssignments =
        await context.roleAssignments.revokeAllForContract(
          contractId,
          actor.id,
          now,
        );
      const revokedRoleInvitations =
        await context.roleInvitations.revokeAllPendingForContract(
          contractId,
          now,
        );
      const revokedPartyInvitations =
        await context.partyInvitations.revokePendingBySource(party.id, now);
      await this.writeActivity(
        context,
        contract,
        actor,
        'contract.deleted',
        `Archived contract ${contract.referenceNumber}.`,
        {
          deletedAt: now.toISOString(),
          status: contract.status,
          revokedRoleAssignments,
          revokedRoleInvitations,
          revokedPartyInvitations,
        },
        now,
      );
    });
  }

  /** What archiving the contract would end, for the confirmation step. */
  async deletionImpact(
    userId: string,
    companyId: string,
    contractId: string,
  ): Promise<ContractDeletionImpact> {
    return this.unitOfWork.execute(async (context) => {
      const { party } = await this.requireOwnedContract(
        context,
        userId,
        companyId,
        contractId,
      );
      const [
        roles,
        pendingRoleInvitationCount,
        pendingPartyInvitationCount,
        otherPartyCount,
        subcontractCount,
      ] = await Promise.all([
        context.roleAssignments.countActiveForContract(contractId),
        context.roleInvitations.countPendingForContract(contractId),
        context.partyInvitations.countPendingBySource(party.id),
        context.parties.countOtherParties(contractId, companyId),
        context.contracts.countActiveChildren(contractId),
      ]);
      return {
        activeRoleAssignmentCount: roles.assignments,
        workspaceAdminCount: roles.workspaceAdmins,
        pendingRoleInvitationCount,
        pendingPartyInvitationCount,
        otherPartyCount,
        subcontractCount,
      };
    });
  }

  async restore(
    userId: string,
    companyId: string,
    contractId: string,
  ): Promise<Contract> {
    return this.unitOfWork.execute(async (context) => {
      const { contract, actor } = await this.requireOwnedContract(
        context,
        userId,
        companyId,
        contractId,
        true,
      );
      if (!contract.deletedAt) {
        throw new ConflictException('This contract is not archived.');
      }
      const now = new Date();
      contract.deletedAt = null;
      contract.deletedByCompanyUserId = null;
      const restored = await context.contracts.save(contract);
      await this.writeActivity(
        context,
        contract,
        actor,
        'contract.restored',
        `Restored contract ${contract.referenceNumber}.`,
        // Access isn't restored: roles revoked on archiving stay revoked.
        { restoredAt: now.toISOString(), status: contract.status },
        now,
      );
      return restored;
    });
  }

  /**
   * Contract sites are contract setup data: the creating company's Company
   * Administrator manages them, separately from project-workspace reads.
   */
  async listSites(
    userId: string,
    companyId: string,
    contractId: string,
  ): Promise<ContractSiteResponse[]> {
    return this.unitOfWork.execute(async (context) => {
      await this.requireOwnedContract(context, userId, companyId, contractId);
      const sites = await context.sites.listByContract(contractId);
      return sites.map(toSiteResponse);
    });
  }

  async createSite(
    userId: string,
    companyId: string,
    contractId: string,
    dto: CreateContractSiteRequestDto,
  ): Promise<ContractSiteResponse> {
    const stateRegion = resolveStateRegion(dto.countryCode, dto.stateRegion);
    return this.unitOfWork.execute(async (context) => {
      const { contract, actor } = await this.requireOwnedContract(
        context,
        userId,
        companyId,
        contractId,
      );
      await this.requireUniqueSiteCode(context, contractId, dto.siteCode);
      const site = await context.sites.create({
        contractId,
        name: dto.name.trim(),
        siteCode: dto.siteCode.trim(),
        addressLine1: dto.addressLine1.trim(),
        city: dto.city.trim(),
        stateRegion,
        countryCode: dto.countryCode,
        latitudeE6: dto.latitudeE6,
        longitudeE6: dto.longitudeE6,
        status: dto.status,
      });
      await this.writeActivity(
        context,
        contract,
        actor,
        'contract.site_created',
        `Added site ${site.siteCode} to ${contract.referenceNumber}.`,
        { siteId: site.id, siteCode: site.siteCode },
        new Date(),
      );
      return toSiteResponse(site);
    });
  }

  async updateSite(
    userId: string,
    companyId: string,
    contractId: string,
    siteId: string,
    dto: UpdateContractSiteRequestDto,
  ): Promise<ContractSiteResponse> {
    const fields = Object.keys(dto) as Array<
      keyof UpdateContractSiteRequestDto
    >;
    if (fields.length === 0) {
      throw new BadRequestException('At least one site field is required.');
    }
    return this.unitOfWork.execute(async (context) => {
      const { contract, actor } = await this.requireOwnedContract(
        context,
        userId,
        companyId,
        contractId,
      );
      const site = await context.sites.findForUpdate(contractId, siteId);
      if (!site) {
        throw new NotFoundException('Site was not found.');
      }
      if (dto.siteCode !== undefined && dto.siteCode !== site.siteCode) {
        await this.requireUniqueSiteCode(context, contractId, dto.siteCode);
      }

      if (dto.name !== undefined) site.name = dto.name.trim();
      if (dto.siteCode !== undefined) site.siteCode = dto.siteCode.trim();
      if (dto.addressLine1 !== undefined) {
        site.addressLine1 = dto.addressLine1.trim();
      }
      if (dto.city !== undefined) site.city = dto.city.trim();
      const stateRegion = resolveStateRegionUpdate(site, dto);
      if (stateRegion !== undefined) site.stateRegion = stateRegion;
      if (dto.countryCode !== undefined) site.countryCode = dto.countryCode;
      if (dto.latitudeE6 !== undefined) site.latitudeE6 = dto.latitudeE6;
      if (dto.longitudeE6 !== undefined) site.longitudeE6 = dto.longitudeE6;
      if (dto.status !== undefined) site.status = dto.status;

      const saved = await context.sites.save(site);
      await this.writeActivity(
        context,
        contract,
        actor,
        'contract.site_updated',
        `Updated site ${saved.siteCode} on ${contract.referenceNumber}.`,
        { siteId: saved.id, fields },
        new Date(),
      );
      return toSiteResponse(saved);
    });
  }

  async getSignatory(
    userId: string,
    companyId: string,
    contractId: string,
  ): Promise<RecordedContractSignatory> {
    return this.unitOfWork.execute(async (context) => {
      await this.lockActiveContract(context, contractId);
      await this.requireContractCompanyAdmin(
        context,
        userId,
        companyId,
        contractId,
      );
      const party = await context.parties.find(contractId, companyId);
      if (!party) {
        throw new NotFoundException('Contract was not found.');
      }
      return toSignatoryResponse(party);
    });
  }

  /**
   * Records the acting company's own signatory on its CONTRACT_PARTY row.
   * Any party's Company Administrator may do this; it never touches another
   * party's signature.
   */
  async recordSignatory(
    userId: string,
    companyId: string,
    contractId: string,
    dto: RecordContractSignatoryRequestDto,
  ): Promise<RecordedContractSignatory> {
    const signedAt = new Date(dto.signedAt);
    if (Number.isNaN(signedAt.getTime()) || signedAt > new Date()) {
      throw new BadRequestException(
        'The signing date must be a valid date that is not in the future.',
      );
    }
    return this.unitOfWork.execute(async (context) => {
      const contract = await this.lockActiveContract(context, contractId);
      const actor = await this.requireContractCompanyAdmin(
        context,
        userId,
        companyId,
        contractId,
      );
      const party = await context.parties.findForUpdate(contractId, companyId);
      if (!party) {
        throw new NotFoundException('Contract was not found.');
      }

      party.signatoryFirstName = dto.signatoryFirstName.trim();
      party.signatoryLastName = dto.signatoryLastName.trim();
      party.signatoryTitle = dto.signatoryTitle.trim();
      party.signedAt = signedAt;
      const saved = await context.parties.save(party);
      await this.writeActivity(
        context,
        contract,
        actor,
        'contract.signatory_recorded',
        `Recorded the signatory for ${contract.referenceNumber}.`,
        { contractPartyId: saved.id, signedAt: signedAt.toISOString() },
        new Date(),
      );
      return toSignatoryResponse(saved);
    });
  }

  async listPartyInvitations(
    userId: string,
    companyId: string,
    contractId: string,
  ): Promise<ContractPartyInvitationResponse[]> {
    return this.unitOfWork.execute(async (context) => {
      const { party } = await this.requireInvitationActor(
        context,
        userId,
        companyId,
        contractId,
      );
      await context.partyInvitations.expirePendingBySource(
        party.id,
        new Date(),
      );
      const rows = await context.partyInvitations.listBySource(party.id);
      return rows.map(toInvitationResponse);
    });
  }

  async inviteCompany(
    userId: string,
    companyId: string,
    contractId: string,
    dto: CreateContractPartyInvitationRequestDto,
  ): Promise<ContractPartyInvitationResponse> {
    const invited = await this.unitOfWork.execute(async (context) => {
      const { contract, actor, party } = await this.requireInvitationActor(
        context,
        userId,
        companyId,
        contractId,
      );
      const targets = await context.companies.findActiveVerifiedByEmail(
        dto.email,
      );
      // At most one verified company holds each email (ux_company_verified_email).
      if (targets.length !== 1) {
        throw new NotFoundException(
          'No verified company uses this email. The company must sign up and verify its company email before it can be invited.',
        );
      }
      const target = targets[0];
      if (target.id === companyId) {
        throw new BadRequestException(
          'A company cannot invite itself to its contract.',
        );
      }
      const targetParty = await context.parties.find(contractId, target.id);
      if (targetParty) {
        throw new ConflictException(
          'This company is already a party to the contract.',
        );
      }
      // A contract is between two companies only.
      if (
        await context.parties.hasPartyOfType(contractId, EPartyType.AWARDED)
      ) {
        throw new ConflictException(
          'This contract already has its awarded party. Each subcontractor needs its own subcontract.',
        );
      }
      if (
        contract.parentContractId &&
        (await context.parties.find(contract.parentContractId, target.id))
          ?.partyType === EPartyType.AWARDING
      ) {
        throw new BadRequestException(
          'The main contract’s client cannot be a party to its subcontract.',
        );
      }

      const now = new Date();
      const duplicateCriteria = {
        sourcePartyId: party.id,
        targetCompanyId: target.id,
        partyType: dto.partyType,
      };
      await context.partyInvitations.expireDuplicatePending(
        duplicateCriteria,
        now,
      );
      const duplicate =
        await context.partyInvitations.findPendingDuplicate(duplicateCriteria);
      if (duplicate) {
        throw new ConflictException(
          'A pending invitation already exists for this company and party type.',
        );
      }

      const token = randomBytes(32).toString('base64url');
      const saved = await context.partyInvitations.create({
        sourceContractPartyId: party.id,
        sourceCompanyId: companyId,
        targetCompanyId: target.id,
        invitedByCompanyUserId: actor.id,
        acceptedByCompanyUserId: null,
        partyType: dto.partyType,
        email: target.email,
        tokenHash: hashToken(token),
        status: 'pending',
        expiresAt: new Date(now.getTime() + INVITATION_TTL_MS),
        respondedAt: null,
        revokedAt: null,
      });
      const inviter = await context.companies.findActiveForShare(companyId);
      await this.writeActivity(
        context,
        contract,
        actor,
        'contract.party_invitation_created',
        `Invited ${target.name} to join ${contract.referenceNumber}.`,
        { invitationId: saved.id, targetCompanyId: target.id },
        now,
      );
      return {
        response: toInvitationResponse(saved),
        email: {
          to: target.email,
          contractTitle: contract.title,
          inviterName: inviter?.name ?? 'A company',
        },
        token,
      };
    });

    // After commit: an invitation the company never received is expired, so
    // the sender can simply invite again.
    const { response, email, token } = invited;
    await sendAfterCommit(
      () =>
        this.mail.sendContractPartyInvitationEmail(
          email.to,
          email.contractTitle,
          email.inviterName,
          dto.partyType,
          token,
        ),
      () =>
        this.unitOfWork.execute((context) =>
          context.partyInvitations.expireIfPending(response.id),
        ),
      (error) =>
        this.logger.error(
          `Unsent contract party invitation ${response.id} could not be expired: ${errorMessage(error)}`,
        ),
    );
    return response;
  }

  async revokeCompanyInvitation(
    userId: string,
    companyId: string,
    contractId: string,
    invitationId: string,
  ): Promise<ContractPartyInvitationResponse> {
    return this.unitOfWork.execute(async (context) => {
      const { contract, actor, party } = await this.requireInvitationActor(
        context,
        userId,
        companyId,
        contractId,
      );
      const invitation =
        await context.partyInvitations.findBySourceAndIdForUpdate(
          invitationId,
          party.id,
        );
      if (!invitation) {
        throw new NotFoundException('Contract invitation was not found.');
      }
      if (
        invitation.status !== 'pending' ||
        invitation.expiresAt <= new Date()
      ) {
        throw new ConflictException(
          'Only a pending, unexpired contract invitation can be revoked.',
        );
      }
      const now = new Date();
      invitation.status = 'revoked';
      invitation.revokedAt = now;
      const saved = await context.partyInvitations.save(invitation);
      await this.writeActivity(
        context,
        contract,
        actor,
        'contract.party_invitation_revoked',
        `Revoked a contract invitation for ${invitation.email}.`,
        { invitationId },
        now,
      );
      return toInvitationResponse(saved);
    });
  }

  async getCompanyInvitationPreview(
    token: string,
  ): Promise<ContractPartyInvitationPreviewResponse> {
    // Expiry is persisted inside the unit of work; the conflict is thrown
    // afterwards so the update is committed rather than rolled back.
    const outcome = await this.unitOfWork.execute(async (context) => {
      const invitation = await context.partyInvitations.findByTokenHash(
        hashToken(token),
      );
      if (!invitation) {
        throw new NotFoundException('Contract invitation was not found.');
      }
      if (invitation.status !== 'pending' || invitation.revokedAt) {
        throw new ConflictException(
          'This contract invitation is no longer active.',
        );
      }
      if (invitation.expiresAt <= new Date()) {
        await context.partyInvitations.expireIfPending(invitation.id);
        return { expired: true as const };
      }
      const source = await context.parties.findByIdWithContractAndCompany(
        invitation.sourceContractPartyId,
      );
      const contract = source?.contract;
      if (!source || !contract || contract.deletedAt) {
        throw new NotFoundException('Contract invitation was not found.');
      }
      return {
        expired: false as const,
        preview: {
          companyId: invitation.targetCompanyId,
          contractTitle: contract.title,
          invitingCompanyName: source.company.name,
          email: invitation.email,
          partyType: invitation.partyType,
          expiresAt: invitation.expiresAt,
        },
      };
    });
    if (outcome.expired) {
      throw new ConflictException('This contract invitation has expired.');
    }
    return outcome.preview;
  }

  async respondToCompanyInvitation(
    userId: string,
    companyId: string,
    token: string,
    decision: 'accept' | 'reject',
  ): Promise<{ status: 'accepted' | 'rejected' | 'expired' }> {
    const tokenHash = hashToken(token);
    return this.respondToPartyInvitation(userId, companyId, decision, {
      find: (context) => context.partyInvitations.findByTokenHash(tokenHash),
      findForUpdate: (context) =>
        context.partyInvitations.findByTokenHashForUpdate(tokenHash),
    });
  }

  /**
   * Invitations for the header company to join other companies' contracts,
   * for its Company Administrators to answer in the app.
   */
  async listIncomingInvitations(
    userId: string,
    companyId: string,
  ): Promise<IncomingContractInvitation[]> {
    return this.unitOfWork.execute(async (context) => {
      await this.requireCompanyAdmin(context, userId, companyId);
      const rows = await context.partyInvitations.listPendingForTarget(
        companyId,
        new Date(),
      );
      return rows.map((row) => ({
        id: row.id,
        contractTitle: row.contractTitle,
        contractReference: row.contractReference,
        invitingCompanyName: row.invitingCompanyName,
        partyType: row.partyType,
        email: row.email,
        createdAt: row.createdAt.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
      }));
    });
  }

  /**
   * Answers an invitation by its id, from the app. Only an invitation
   * addressed to the header company is found; the checks are the same as for
   * the email link.
   */
  async respondToIncomingInvitation(
    userId: string,
    companyId: string,
    invitationId: string,
    decision: 'accept' | 'reject',
  ): Promise<{ status: 'accepted' | 'rejected' | 'expired' }> {
    return this.respondToPartyInvitation(userId, companyId, decision, {
      find: (context) =>
        context.partyInvitations.findByIdForTarget(invitationId, companyId),
      findForUpdate: (context) =>
        context.partyInvitations.findByIdForTargetForUpdate(
          invitationId,
          companyId,
        ),
    });
  }

  /**
   * Shared by the email link and the in-app answer. The contract is locked
   * before the invitation, the order every contract change uses.
   */
  private async respondToPartyInvitation(
    userId: string,
    companyId: string,
    decision: 'accept' | 'reject',
    locate: {
      find: (
        context: IContractLifecycleContext,
      ) => Promise<ContractPartyInvitation | null>;
      findForUpdate: (
        context: IContractLifecycleContext,
      ) => Promise<ContractPartyInvitation | null>;
    },
  ): Promise<{ status: 'accepted' | 'rejected' | 'expired' }> {
    const sourceContractId = await this.unitOfWork.execute(async (context) => {
      const preflight = await locate.find(context);
      if (!preflight) {
        throw new NotFoundException('Contract invitation was not found.');
      }
      const source = await context.parties.findById(
        preflight.sourceContractPartyId,
      );
      if (!source) {
        throw new NotFoundException('Contract invitation was not found.');
      }
      return source.contractId;
    });

    const result = await this.unitOfWork.execute(async (context) => {
      const contract = await this.lockActiveContract(context, sourceContractId);
      const invitation = await locate.findForUpdate(context);
      if (!invitation) {
        throw new NotFoundException('Contract invitation was not found.');
      }
      if (invitation.targetCompanyId !== companyId) {
        throw new ForbiddenException(
          'This invitation was sent to a different company.',
        );
      }
      if (invitation.status !== 'pending' || invitation.revokedAt) {
        throw new ConflictException(
          'This contract invitation has already been used.',
        );
      }
      const now = new Date();
      if (invitation.expiresAt <= now) {
        invitation.status = 'expired';
        await context.partyInvitations.save(invitation);
        return { status: 'expired' as const };
      }

      const actor = await this.requireCompanyAdmin(context, userId, companyId);
      const targetCompany =
        await context.companies.findActiveForShare(companyId);
      if (
        !targetCompany?.verifiedAt ||
        targetCompany.email.toLowerCase() !== invitation.email.toLowerCase()
      ) {
        throw new ForbiddenException(
          'The invited company must remain verified and match the invitation email.',
        );
      }

      if (decision === 'accept') {
        const duplicateParty = await context.parties.find(
          contract.id,
          companyId,
        );
        if (duplicateParty) {
          throw new ConflictException(
            'This company is already a party to the contract.',
          );
        }
        if (
          await context.parties.hasPartyOfType(contract.id, EPartyType.AWARDED)
        ) {
          throw new ConflictException(
            'This contract already has its awarded party.',
          );
        }
        await context.parties.create({
          contractId: contract.id,
          companyId,
          partyType: invitation.partyType,
        });
        invitation.status = 'accepted';
        invitation.acceptedByCompanyUserId = actor.id;
      } else {
        invitation.status = 'rejected';
      }
      invitation.respondedAt = now;
      await context.partyInvitations.save(invitation);
      await this.writeActivity(
        context,
        contract,
        actor,
        decision === 'accept'
          ? 'contract.party_invitation_accepted'
          : 'contract.party_invitation_rejected',
        `${targetCompany.name} ${decision}ed the contract invitation.`,
        { invitationId: invitation.id, decision },
        now,
      );
      return { status: invitation.status as 'accepted' | 'rejected' };
    });
    if (result.status === 'expired') {
      throw new ConflictException('This contract invitation has expired.');
    }
    return result;
  }

  private async requireCompanyAdmin(
    context: IContractLifecycleContext,
    userId: string,
    companyId: string,
  ): Promise<CompanyUser> {
    const company = await context.companies.findActiveForShare(companyId);
    if (!company) {
      throw new ForbiddenException('Active company membership is required.');
    }
    const actor = await context.memberships.findActiveForUpdate(
      userId,
      companyId,
    );
    if (!actor || actor.companyRole !== ECompanyRole.COMPANY_ADMIN) {
      throw new ForbiddenException(
        'Only a Company Administrator can manage this contract.',
      );
    }
    return actor;
  }

  /**
   * `requireCompanyAdmin` for one contract. A caller who isn't allowed to
   * manage it and can't even see it (no role on it, not a Company
   * Administrator of a party company) gets the same 404 as for a contract
   * that doesn't exist, so a 403 never confirms that the contract exists.
   */
  private async requireContractCompanyAdmin(
    context: IContractLifecycleContext,
    userId: string,
    companyId: string,
    contractId: string,
  ): Promise<CompanyUser> {
    try {
      return await this.requireCompanyAdmin(context, userId, companyId);
    } catch (error) {
      if (
        error instanceof ForbiddenException &&
        !(await this.canSeeContract(context, userId, companyId, contractId))
      ) {
        throw new NotFoundException('Contract was not found.');
      }
      throw error;
    }
  }

  /**
   * The contract visibility rule (see ContractAccessService): an active
   * member of a party company who holds an active role on that party, or is
   * its Company Administrator.
   */
  private async canSeeContract(
    context: IContractLifecycleContext,
    userId: string,
    companyId: string,
    contractId: string,
  ): Promise<boolean> {
    const member = await context.memberships.findActive(userId, companyId);
    if (!member) return false;
    const party = await context.parties.find(contractId, companyId);
    if (!party) return false;
    if (member.companyRole === ECompanyRole.COMPANY_ADMIN) return true;
    return context.roleAssignments.hasAnyActiveAssignment({
      companyId,
      contractPartyId: party.id,
      companyUserId: member.id,
    });
  }

  private async requireOwnedContract(
    context: IContractLifecycleContext,
    userId: string,
    companyId: string,
    contractId: string,
    allowArchived = false,
  ): Promise<{ contract: Contract; actor: CompanyUser; party: ContractParty }> {
    const contract = await context.contracts.findForUpdate(contractId);
    if (
      !contract ||
      contract.createdByCompanyId !== companyId ||
      (!allowArchived && contract.deletedAt)
    ) {
      throw new NotFoundException('Contract was not found.');
    }
    const actor = await this.requireContractCompanyAdmin(
      context,
      userId,
      companyId,
      contractId,
    );
    const party = await context.parties.findForShare(contractId, companyId);
    if (!party) {
      throw new NotFoundException('Contract was not found.');
    }
    return { contract, actor, party };
  }

  /**
   * Copies the lifecycle template's stages to a new contract, all planned
   * and applicable, over the contract's planned dates, each with an
   * `initialised` history row. The Client Project Manager adjusts them
   * while the contract is a draft (decision D-4).
   */
  private async copyLifecycleStages(
    context: IContractLifecycleContext,
    contract: Contract,
    templateStages: readonly LifecycleTemplateStage[],
    actor: CompanyUser,
    now: Date,
  ): Promise<void> {
    const startDate = datePart(contract.startDate)!;
    const endDate = datePart(contract.endDate)!;
    const stages = await context.stages.createMany(
      templateStages.map((templateStage) => ({
        contractId: contract.id,
        name: templateStage.name,
        description: templateStage.description,
        sequence: templateStage.sequence,
        status: EStatus.PLANNED,
        weightBps: templateStage.defaultWeightBps,
        plannedStartDate: startDate,
        plannedEndDate: endDate,
        actualStartDate: null,
        actualEndDate: null,
        stageCode: templateStage.stageCode,
        templateStageId: templateStage.id,
        isApplicable: true,
        applicabilityReason: null,
        applicabilityDecidedById: null,
        applicabilityDecidedAt: null,
      })),
    );
    for (const stage of stages) {
      await context.stageHistory.record({
        contractId: contract.id,
        contractStageId: stage.id,
        eventType: EStageHistoryEvent.INITIALISED,
        fromStatus: null,
        toStatus: stage.status,
        fromApplicable: null,
        toApplicable: true,
        fromWeightBps: null,
        toWeightBps: stage.weightBps,
        reason: null,
        actorCompanyUserId: actor.id,
        occurredAt: now,
      });
    }
  }

  /**
   * Checks a contract can be activated, and completes the stages that
   * complete on activation (Contract Award), with their history:
   * - Both parties are on the contract and have recorded a signature (D-5).
   * - On a contract created from a lifecycle, the stages that apply and
   *   aren't cancelled total exactly 10,000 bps (D-6).
   */
  private async prepareActivation(
    context: IContractLifecycleContext,
    contract: Contract,
    actor: CompanyUser,
    reason: string,
    now: Date,
  ): Promise<void> {
    const signatures = await context.parties.countSignatures(contract.id);
    if (signatures.parties < 2 || signatures.signed < signatures.parties) {
      throw new ConflictException(
        'Both parties must be on the contract and have recorded their signatory before it is activated.',
      );
    }
    if (!contract.lifecycleTemplateVersionId) return;
    const stages = await context.stages.listForUpdate(contract.id);
    const total = countedStages(stages).reduce(
      (sum, stage) => sum + stage.weightBps,
      0,
    );
    if (total !== FULL_BPS) {
      throw new ConflictException(
        `The weights of the stages that apply must total 100% before activation; they total ${total / 100}%.`,
      );
    }
    const day = dayInTimeZone(now, contract.timezone);
    for (const stage of stages) {
      if (
        stage.stageCode !== ELifecycleStageCode.CONTRACT_AWARD ||
        !stage.isApplicable ||
        stage.status === EStatus.COMPLETED ||
        stage.status === EStatus.CANCELLED
      ) {
        continue;
      }
      const from = stage.status;
      stage.status = EStatus.COMPLETED;
      stage.actualStartDate = stage.actualStartDate ?? day;
      stage.actualEndDate = day;
      await context.stages.save(stage);
      await context.stageHistory.record({
        contractId: contract.id,
        contractStageId: stage.id,
        eventType: EStageHistoryEvent.STATUS_CHANGED,
        fromStatus: from,
        toStatus: EStatus.COMPLETED,
        fromApplicable: null,
        toApplicable: null,
        fromWeightBps: null,
        toWeightBps: null,
        reason: `Completed on activation: ${reason}`,
        actorCompanyUserId: actor.id,
        occurredAt: now,
      });
    }
  }

  /**
   * A subcontract's parent must be a main contract (not itself a
   * subcontract), not archived, and draft or active. Only the company that
   * is the AWARDED party on it may subcontract its work (it becomes the
   * subcontract's AWARDING party). The parent is locked so it can't be
   * archived meanwhile.
   */
  private async requireEligibleParent(
    context: IContractLifecycleContext,
    parentContractId: string,
    companyId: string,
  ): Promise<void> {
    const parent =
      await context.contracts.findActiveForUpdate(parentContractId);
    const parentParty = parent
      ? await context.parties.find(parent.id, companyId)
      : null;
    // A contract the company isn't party to is not revealed.
    if (!parent || !parentParty) {
      throw new NotFoundException('Parent contract was not found.');
    }
    if (parent.parentContractId) {
      throw new BadRequestException(
        'A subcontract cannot have subcontracts. Choose the main contract as the parent.',
      );
    }
    if (parentParty.partyType !== EPartyType.AWARDED) {
      throw new ForbiddenException(
        'Only the awarded party on the main contract can create a subcontract of it.',
      );
    }
    if (
      parent.status !== EContractStatus.DRAFT &&
      parent.status !== EContractStatus.ACTIVE
    ) {
      throw new ConflictException(
        `Subcontracts can only be added to a draft or active main contract; this one is ${parent.status}.`,
      );
    }
  }

  /**
   * Who may list, send and revoke party invitations. On a main contract, the
   * creating company's Company Administrator (`requireOwnedContract`). On a
   * subcontract, only a member of the creating company who holds an active
   * Contractor Project Lead role on the main contract, through the company's
   * AWARDED party there. Company Administrator rights alone never suffice
   * for a subcontract. Visibility comes first, so a caller who can't see the
   * subcontract gets the same 404 as for a missing contract.
   */
  private async requireInvitationActor(
    context: IContractLifecycleContext,
    userId: string,
    companyId: string,
    contractId: string,
  ): Promise<{ contract: Contract; actor: CompanyUser; party: ContractParty }> {
    const contract = await context.contracts.findForUpdate(contractId);
    if (
      !contract ||
      contract.createdByCompanyId !== companyId ||
      contract.deletedAt
    ) {
      throw new NotFoundException('Contract was not found.');
    }
    if (!contract.parentContractId) {
      return this.requireOwnedContract(context, userId, companyId, contractId);
    }
    if (!(await this.canSeeContract(context, userId, companyId, contractId))) {
      throw new NotFoundException('Contract was not found.');
    }
    const actor = await context.memberships.findActiveForUpdate(
      userId,
      companyId,
    );
    if (!actor) {
      throw new ForbiddenException('Active company membership is required.');
    }
    if (
      !(await this.holdsMainContractProjectLead(
        context,
        contract.parentContractId,
        companyId,
        actor.id,
      ))
    ) {
      throw new ForbiddenException(
        'Only the main contractor’s Contractor Project Lead on the main contract can invite subcontractors.',
      );
    }
    const party = await context.parties.findForShare(contractId, companyId);
    if (!party) {
      throw new NotFoundException('Contract was not found.');
    }
    return { contract, actor, party };
  }

  /**
   * The creator of a subcontract: an active member of the main contract's
   * AWARDED company holding an active Contractor Project Lead role on the
   * main contract. The parent is checked (and locked) first, so a company
   * that can't see it gets the same 404 as for a missing contract.
   */
  private async requireSubcontractCreator(
    context: IContractLifecycleContext,
    userId: string,
    companyId: string,
    parentContractId: string,
  ): Promise<CompanyUser> {
    const company = await context.companies.findActiveForShare(companyId);
    const actor = company
      ? await context.memberships.findActiveForUpdate(userId, companyId)
      : null;
    if (!actor) {
      throw new ForbiddenException('Active company membership is required.');
    }
    await this.requireEligibleParent(context, parentContractId, companyId);
    if (
      !(await this.holdsMainContractProjectLead(
        context,
        parentContractId,
        companyId,
        actor.id,
      ))
    ) {
      throw new ForbiddenException(
        'Only the Contractor Project Lead on the main contract can create its subcontracts.',
      );
    }
    return actor;
  }

  /**
   * Whether the member holds an active Contractor Project Lead role on the
   * (not archived) main contract, through their company's AWARDED party.
   */
  private async holdsMainContractProjectLead(
    context: IContractLifecycleContext,
    mainContractId: string,
    companyId: string,
    companyUserId: string,
  ): Promise<boolean> {
    const main = await context.contracts.findActiveById(mainContractId);
    if (!main) return false;
    const mainParty = await context.parties.find(main.id, companyId);
    if (!mainParty || mainParty.partyType !== EPartyType.AWARDED) return false;
    return context.roleAssignments.hasActiveAssignment({
      companyId,
      contractPartyId: mainParty.id,
      companyUserId,
      role: EContractorContractRole.CONTRACTOR_PROJECT_LEAD,
    });
  }

  private async requireUniqueSiteCode(
    context: IContractLifecycleContext,
    contractId: string,
    siteCode: string,
  ): Promise<void> {
    if (await context.sites.findByCode(contractId, siteCode.trim())) {
      throw new ConflictException(
        'A site with this code already exists on the contract.',
      );
    }
  }

  private async lockActiveContract(
    context: IContractLifecycleContext,
    contractId: string,
  ): Promise<Contract> {
    const contract = await context.contracts.findActiveForUpdate(contractId);
    if (!contract) {
      throw new NotFoundException('Contract was not found.');
    }
    return contract;
  }

  private async requireTransitionActor(
    context: IContractLifecycleContext,
    userId: string,
    companyId: string,
    contractId: string,
    isSubcontract: boolean,
  ): Promise<CompanyUser> {
    const actor = await context.memberships.findActiveForUpdate(
      userId,
      companyId,
    );
    if (!actor) {
      throw new ForbiddenException('Active company membership is required.');
    }
    const party = await context.parties.findForShare(contractId, companyId);
    if (!party) {
      throw new NotFoundException('Contract was not found.');
    }
    const authorizedRole = statusRole(party.partyType);
    const hasAssignment =
      authorizedRole !== null &&
      (await context.roleAssignments.hasActiveAssignmentForShare({
        companyId,
        contractPartyId: party.id,
        companyUserId: actor.id,
        role: authorizedRole,
      }));
    if (!hasAssignment) {
      if (
        !(await this.canSeeContract(context, userId, companyId, contractId))
      ) {
        throw new NotFoundException('Contract was not found.');
      }
      // On a subcontract the role reads Main Contractor Project Manager.
      throw new ForbiddenException(
        `Only the awarding party’s ${contractRoleLabel(
          EClientContractRole.CLIENT_PROJECT_MANAGER,
          isSubcontract,
        )} can change the contract’s status.`,
      );
    }
    return actor;
  }

  private async writeActivity(
    context: IContractLifecycleContext,
    contract: Contract,
    actor: CompanyUser,
    action: string,
    summary: string,
    changes: Record<string, unknown>,
    occurredAt: Date,
  ): Promise<void> {
    await context.activity.record({
      contractId: contract.id,
      companyId: actor.companyId,
      actorUserId: actor.id,
      action,
      summary,
      changes,
      occurredAt,
    });
  }
}
function parseDate(value: string): Date {
  return new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
}

function datePart(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  if (typeof value === 'string') return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

function validateDateRange(
  awardDate: Date | string,
  startDate: Date | string,
  endDate: Date | string,
  revisedEndDate?: Date | string | null,
): void {
  const award = datePart(awardDate);
  const start = datePart(startDate);
  const end = datePart(endDate);
  const revised = datePart(revisedEndDate);
  if (!award || !start || !end || start > end) {
    throw new BadRequestException(
      'The contract start date must not be after its end date.',
    );
  }
  if (revised && revised < end) {
    throw new BadRequestException(
      'The revised end date must not be before the planned end date.',
    );
  }
}

function toSiteResponse(site: ContractSite): ContractSiteResponse {
  return {
    id: site.id,
    contractId: site.contractId,
    name: site.name,
    siteCode: site.siteCode,
    addressLine1: site.addressLine1,
    city: site.city,
    stateRegion: site.stateRegion,
    countryCode: site.countryCode,
    latitudeE6: site.latitudeE6,
    longitudeE6: site.longitudeE6,
    status: site.status,
    createdAt: site.createdAt.toISOString(),
    updatedAt: site.updatedAt.toISOString(),
  };
}

function toSignatoryResponse(party: ContractParty): RecordedContractSignatory {
  return {
    id: party.id,
    companyId: party.companyId,
    partyType: party.partyType,
    signatoryFirstName: party.signatoryFirstName,
    signatoryLastName: party.signatoryLastName,
    signatoryTitle: party.signatoryTitle,
    signedAt: party.signedAt,
  };
}

function toInvitationResponse(
  invitation: ContractPartyInvitation,
): ContractPartyInvitationResponse {
  return {
    id: invitation.id,
    email: invitation.email,
    partyType: invitation.partyType,
    status: invitation.status,
    createdAt: invitation.createdAt,
    expiresAt: invitation.expiresAt,
    respondedAt: invitation.respondedAt,
    revokedAt: invitation.revokedAt,
  };
}

function isUniqueReferenceConflict(error: unknown): boolean {
  if (
    typeof error !== 'object' ||
    error === null ||
    !('driverError' in error)
  ) {
    return false;
  }
  const driverError = error.driverError;
  return (
    typeof driverError === 'object' &&
    driverError !== null &&
    'code' in driverError &&
    driverError.code === '23505' &&
    'constraint' in driverError &&
    driverError.constraint === 'UQ_4eb2644094e921caea38a4fe908'
  );
}
