import type { IPersistencePage } from '../../../common/application/pagination.interface';
import type { IUnitOfWork } from '../../../common/application/unit-of-work.interface';
import type { ICompanyScope } from '../../../common/database/repositories/company-scope.interface';
import type { ICompanyAuditLogWriter } from '../../identity/interface/company-admin-persistence.interface';
import type { ContractGroupMember } from '../entities/contract-group-member.entity';
import type { ContractGroup } from '../entities/contract-group.entity';

/**
 * Contract groups' persistence. Every operation is limited to the one
 * company in its scope, so a group or member row of another company is
 * never found, changed or counted.
 */
export const CONTRACT_GROUP_UNIT_OF_WORK = Symbol(
  'CONTRACT_GROUP_UNIT_OF_WORK',
);
export const CONTRACT_GROUP_READER = Symbol('CONTRACT_GROUP_READER');

type Scope = ICompanyScope;

export interface IContractGroupContext {
  groups: {
    findForUpdate(scope: Scope, groupId: string): Promise<ContractGroup | null>;
    /** Whether another group of the company has this name, ignoring case. */
    nameTaken(scope: Scope, name: string, exceptId?: string): Promise<boolean>;
    create(
      scope: Scope,
      data: Pick<ContractGroup, 'name' | 'description' | 'createdById'>,
    ): Promise<ContractGroup>;
    update(
      scope: Scope,
      groupId: string,
      changes: Partial<Pick<ContractGroup, 'name' | 'description'>>,
    ): Promise<ContractGroup>;
    /** Deletes the group; its member rows go with it. */
    delete(scope: Scope, groupId: string): Promise<void>;
  };
  members: {
    findForUpdate(
      scope: Scope,
      contractId: string,
    ): Promise<ContractGroupMember | null>;
    create(
      scope: Scope,
      data: Pick<ContractGroupMember, 'groupId' | 'contractId' | 'addedById'>,
    ): Promise<ContractGroupMember>;
    move(
      scope: Scope,
      memberId: string,
      groupId: string,
      addedById: string,
    ): Promise<void>;
    /** Removes the contract from its group, if it is in one. */
    delete(scope: Scope, contractId: string): Promise<void>;
    countInGroup(scope: Scope, groupId: string): Promise<number>;
  };
  /**
   * The company audit trail, on the same transaction: an entry is kept
   * exactly when the change it records is. Provided by the identity module.
   */
  audit: ICompanyAuditLogWriter;
}

export type IContractGroupUnitOfWork = IUnitOfWork<IContractGroupContext>;

export interface IContractGroupReader {
  /** The company's groups by name. */
  page(
    scope: Scope,
    page: { skip: number; take: number },
  ): Promise<IPersistencePage<ContractGroup>>;
  find(scope: Scope, groupId: string): Promise<ContractGroup | null>;
  /** Member contract ids of the given groups. */
  contractIdsOf(
    scope: Scope,
    groupIds: string[],
  ): Promise<Array<{ groupId: string; contractId: string }>>;
  /** The group a contract is in, if any. */
  groupOfContract(
    scope: Scope,
    contractId: string,
  ): Promise<{ id: string; name: string } | null>;
}
