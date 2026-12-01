import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  EContractStatus,
  EPartyType,
  type ContractRole,
} from '@contractflow/contracts-schema';
import type { ActivityEntryInput } from '../../../common/application/activity-entry';
import type { IContractCompanyScope } from '../../../common/database/repositories/contract-scope.interface';
import type { ContractParty } from '../../contract/entities/contract-party.entity';
import type { CompanyUser } from '../../identity/entities/company-user.entity';
import type { IIncidentContext } from '../interface/incident-persistence.interface';

type Scope = IContractCompanyScope;

/** The member acting, and the side they act for. */
export interface HseActor {
  member: CompanyUser;
  party: ContractParty;
}

/** HSE records are kept on live contracts: active, suspended or in defects liability. */
export const LIVE_CONTRACT_STATUSES: readonly EContractStatus[] = [
  EContractStatus.ACTIVE,
  EContractStatus.SUSPENDED,
  EContractStatus.DEFECTS_LIABILITY,
];

/**
 * The caller's membership and side, holding one of the roles on that side
 * (either side when `side` is null). Checked inside the transaction.
 */
export async function requireHseRole(
  context: IIncidentContext,
  scope: Scope,
  userId: string,
  side: EPartyType | null,
  roles: readonly ContractRole[],
  refusal: string,
): Promise<HseActor> {
  const member = await context.memberships.findActiveForUpdate(scope, userId);
  if (!member)
    throw new ForbiddenException('Active company membership is required.');
  const party = await context.parties.findOwnForShare(scope);
  if (!party) throw new NotFoundException('Contract was not found.');
  if (side === null || party.partyType === side) {
    for (const role of roles) {
      if (
        await context.roleAssignments.hasActiveRoleForShare(
          scope,
          member.id,
          party.id,
          role,
        )
      ) {
        return { member, party };
      }
    }
  }
  throw new ForbiddenException(refusal);
}

/** Locks the contract and checks it is live. `records` names what can't change. */
export async function lockLiveContract(
  context: IIncidentContext,
  scope: Scope,
  actor: HseActor,
  mode: 'share' | 'update',
  records: string,
) {
  const contract = await context.contracts.findActiveForLock(
    scope,
    actor.member.id,
    mode,
  );
  if (!contract)
    throw new ConflictException(
      `This contract is archived; its ${records} can’t change.`,
    );
  if (!LIVE_CONTRACT_STATUSES.includes(contract.status)) {
    throw new ConflictException(
      `HSE ${records} are recorded while the contract is active, suspended or in its defects liability period; it is ${contract.status.replace(/_/g, ' ')}.`,
    );
  }
  return contract;
}

/** An HSE workspace activity entry, recorded for the actor's company. */
export function logHse(
  context: IIncidentContext,
  scope: Scope,
  actor: HseActor,
  entityType: string,
  entityId: string,
  entry: Pick<ActivityEntryInput, 'action' | 'summary'> &
    Partial<Pick<ActivityEntryInput, 'reason' | 'changes' | 'metadata'>>,
): Promise<void> {
  return context.activity.record(scope, {
    ...entry,
    entityType,
    entityId,
    contractId: scope.contractId,
    companyId: actor.member.companyId,
    actorUserId: actor.member.id,
    workspace: 'hse',
    occurredAt: new Date(),
  });
}

export const AWARDED = EPartyType.AWARDED;
export const AWARDING = EPartyType.AWARDING;
