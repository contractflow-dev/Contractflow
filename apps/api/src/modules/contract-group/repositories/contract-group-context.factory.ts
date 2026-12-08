import type { EntityManager } from 'typeorm';
import type { ITransactionContextFactory } from '../../../common/database/transaction-context.factory.interface';
import type { ICompanyAuditLogWriterFactory } from '../../identity/repositories/company-audit-log-writer.factory';
import { ContractGroupMember } from '../entities/contract-group-member.entity';
import { ContractGroup } from '../entities/contract-group.entity';
import type {
  IContractGroupContext,
  IContractGroupReader,
} from '../interfaces/contract-group-persistence.interface';
import {
  ContractGroupMemberRepository,
  ContractGroupRepository,
} from './contract-group.repositories';

function repositoriesFor(manager: EntityManager) {
  return {
    groups: new ContractGroupRepository(manager.getRepository(ContractGroup)),
    members: new ContractGroupMemberRepository(
      manager.getRepository(ContractGroupMember),
    ),
  };
}

/**
 * Builds the contract-group repositories on one transaction, with the
 * identity module's audit writer on the same transaction.
 */
export class ContractGroupContextFactory implements ITransactionContextFactory<IContractGroupContext> {
  constructor(private readonly audit: ICompanyAuditLogWriterFactory) {}

  create(manager: EntityManager): IContractGroupContext {
    const { groups, members } = repositoriesFor(manager);
    return {
      groups: {
        findForUpdate: (scope, groupId) => groups.findForUpdate(scope, groupId),
        nameTaken: (scope, name, exceptId) =>
          groups.nameTaken(scope, name, exceptId),
        create: (scope, data) => groups.createGroup(scope, data),
        update: (scope, groupId, changes) =>
          groups.update(scope, groupId, changes),
        delete: (scope, groupId) => groups.delete(scope, groupId),
      },
      members: {
        findForUpdate: (scope, contractId) =>
          members.findForUpdate(scope, contractId),
        create: (scope, data) => members.createMember(scope, data),
        move: async (scope, memberId, groupId, addedById) => {
          await members.update(scope, memberId, { groupId, addedById });
        },
        delete: async (scope, contractId) => {
          await members.deleteMany(scope, { contractId });
        },
        countInGroup: (scope, groupId) => members.count(scope, { groupId }),
      },
      audit: this.audit.create(manager),
    };
  }
}

/** Reads outside a transaction. */
export class TypeOrmContractGroupReader implements IContractGroupReader {
  private readonly r: ReturnType<typeof repositoriesFor>;

  constructor(manager: EntityManager) {
    this.r = repositoriesFor(manager);
  }

  page: IContractGroupReader['page'] = (scope, page) =>
    this.r.groups.page(scope, page);

  find: IContractGroupReader['find'] = (scope, groupId) =>
    this.r.groups.findById(scope, groupId);

  contractIdsOf: IContractGroupReader['contractIdsOf'] = (scope, groupIds) =>
    this.r.members.contractIdsOf(scope, groupIds);

  groupOfContract: IContractGroupReader['groupOfContract'] = (
    scope,
    contractId,
  ) => this.r.members.groupOfContract(scope, contractId);
}
