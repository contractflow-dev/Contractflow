import type { ICompanyAuditEntry } from '../../identity/interface/company-admin-persistence.interface';

/**
 * The company audit entries for contract-group changes. Each names what it
 * is about as it was at the time, so a later rename, deletion or loss of
 * access to a contract still leaves a readable record.
 */
export const CONTRACT_GROUP_AUDIT_ACTIONS = {
  created: 'contract_group.created',
  updated: 'contract_group.updated',
  deleted: 'contract_group.deleted',
  contractAdded: 'contract_group.contract_added',
  contractMoved: 'contract_group.contract_moved',
  contractRemoved: 'contract_group.contract_removed',
} as const;

const ENTITY_TYPE = 'contract_group';

/** Who acted, in which company, and when. */
export interface AuditActor {
  companyId: string;
  userId: string;
  companyUserId: string;
  at: Date;
}

interface GroupRef {
  id: string;
  name: string;
}

interface ContractRef {
  id: string;
  referenceNumber: string;
  title: string;
}

const base = (actor: AuditActor, group: GroupRef) => ({
  companyId: actor.companyId,
  actorUserId: actor.userId,
  actorCompanyUserId: actor.companyUserId,
  entityType: ENTITY_TYPE,
  entityId: group.id,
  occurredAt: actor.at,
});

const contractChanges = (contract: ContractRef) => ({
  contractId: contract.id,
  contractReference: contract.referenceNumber,
  contractTitle: contract.title,
});

export function groupCreated(
  actor: AuditActor,
  group: GroupRef & { description: string | null },
): ICompanyAuditEntry {
  return {
    ...base(actor, group),
    action: CONTRACT_GROUP_AUDIT_ACTIONS.created,
    summary: `Created contract group “${group.name}”.`,
    changes: { groupName: group.name, description: group.description },
  };
}

/**
 * The fields that changed, before and after, or null when nothing did (no
 * entry is written then).
 */
export function groupUpdated(
  actor: AuditActor,
  before: GroupRef & { description: string | null },
  after: GroupRef & { description: string | null },
): ICompanyAuditEntry | null {
  const changes: Record<string, { from: string | null; to: string | null }> =
    {};
  if (before.name !== after.name) {
    changes.name = { from: before.name, to: after.name };
  }
  if (before.description !== after.description) {
    changes.description = { from: before.description, to: after.description };
  }
  if (Object.keys(changes).length === 0) return null;
  return {
    ...base(actor, after),
    action: CONTRACT_GROUP_AUDIT_ACTIONS.updated,
    summary: changes.name
      ? `Renamed contract group “${before.name}” to “${after.name}”.`
      : `Changed the description of contract group “${after.name}”.`,
    changes: { groupName: after.name, ...changes },
  };
}

export function groupDeleted(
  actor: AuditActor,
  group: GroupRef,
  contractCount: number,
): ICompanyAuditEntry {
  const ungrouped =
    contractCount === 0
      ? ''
      : ` ${contractCount} contract${contractCount === 1 ? '' : 's'} ungrouped.`;
  return {
    ...base(actor, group),
    action: CONTRACT_GROUP_AUDIT_ACTIONS.deleted,
    summary: `Deleted contract group “${group.name}”.${ungrouped}`,
    changes: { groupName: group.name, contractCount },
  };
}

export function contractAdded(
  actor: AuditActor,
  group: GroupRef,
  contract: ContractRef,
): ICompanyAuditEntry {
  return {
    ...base(actor, group),
    action: CONTRACT_GROUP_AUDIT_ACTIONS.contractAdded,
    summary: `Added ${contract.referenceNumber} to contract group “${group.name}”.`,
    changes: { groupName: group.name, ...contractChanges(contract) },
  };
}

export function contractMoved(
  actor: AuditActor,
  from: GroupRef,
  to: GroupRef,
  contract: ContractRef,
): ICompanyAuditEntry {
  return {
    ...base(actor, to),
    action: CONTRACT_GROUP_AUDIT_ACTIONS.contractMoved,
    summary: `Moved ${contract.referenceNumber} from contract group “${from.name}” to “${to.name}”.`,
    changes: {
      groupName: to.name,
      fromGroupId: from.id,
      fromGroupName: from.name,
      ...contractChanges(contract),
    },
  };
}

export function contractRemoved(
  actor: AuditActor,
  group: GroupRef,
  contract: ContractRef,
): ICompanyAuditEntry {
  return {
    ...base(actor, group),
    action: CONTRACT_GROUP_AUDIT_ACTIONS.contractRemoved,
    summary: `Removed ${contract.referenceNumber} from contract group “${group.name}”.`,
    changes: { groupName: group.name, ...contractChanges(contract) },
  };
}
