import { Inject, Injectable } from '@nestjs/common';
import type { ContractRole, EPartyType } from '@contractflow/contracts-schema';
import {
  CONTRACT_RECIPIENTS_READER,
  type IContractNoticeRecord,
  type IContractReader,
  type IContractRecipientsReader,
  type IRoleHolderRecord,
} from '../interfaces/contract-recipients-persistence.interface';
import { WORKSPACE_ROLES, type ContractWorkspace } from './contract-workspace';

export type { IContractNoticeRecord, IContractReader, IRoleHolderRecord };

/**
 * For other modules that tell people about contract work (notifications):
 * who holds which role on a contract. Reads only; it authorizes nothing, so
 * callers use it only to decide whom to tell, never to grant access.
 */
@Injectable()
export class ContractRecipientsService {
  constructor(
    @Inject(CONTRACT_RECIPIENTS_READER)
    private readonly reader: IContractRecipientsReader,
  ) {}

  findContract(contractId: string): Promise<IContractNoticeRecord | null> {
    return this.reader.findContract(contractId);
  }

  findPartyCompany(
    contractId: string,
    partyType: EPartyType,
  ): Promise<string | null> {
    return this.reader.findPartyCompany(contractId, partyType);
  }

  findRoleHolders(
    contractId: string,
    partyType: EPartyType,
    roles: readonly ContractRole[],
  ): Promise<IRoleHolderRecord[]> {
    return this.reader.findRoleHolders(contractId, partyType, roles);
  }

  /** Whether the member holds a role in the workspace (any role for none). */
  holdsWorkspaceRole(
    contractId: string,
    companyUserId: string,
    workspace: ContractWorkspace | null,
  ): Promise<boolean> {
    return this.reader.holdsRole(
      contractId,
      companyUserId,
      workspace ? WORKSPACE_ROLES[workspace] : undefined,
    );
  }

  findAssignedCompany(
    contractId: string,
    companyUserId: string,
  ): Promise<string | null> {
    return this.reader.findAssignedCompany(contractId, companyUserId);
  }

  findVisibleContracts(
    reader: IContractReader,
    contractIds: string[],
  ): Promise<string[]> {
    return this.reader.findVisibleContracts(reader, [...new Set(contractIds)]);
  }
}
