import type { ContractRole, EPartyType } from '@contractflow/contracts-schema';

/** Injection token for the reads that decide who hears about contract work. */
export const CONTRACT_RECIPIENTS_READER = Symbol('CONTRACT_RECIPIENTS_READER');

export interface IContractNoticeRecord {
  id: string;
  referenceNumber: string;
  title: string;
  archived: boolean;
}

/** A member holding a role through a party, with the party's company. */
export interface IRoleHolderRecord {
  companyUserId: string;
  companyId: string;
}

/**
 * Who on a contract holds which role, from the contract module's own tables
 * (contract, party, role assignment). Whether a member is still active in
 * their company is identity's to say, not this.
 */
/** Who is reading: their membership, company, and whether they administer it. */
export interface IContractReader {
  companyUserId: string;
  companyId: string;
  isCompanyAdmin: boolean;
}

export interface IContractRecipientsReader {
  findContract(contractId: string): Promise<IContractNoticeRecord | null>;
  /** The company of the contract's party of this type, if it has one. */
  findPartyCompany(
    contractId: string,
    partyType: EPartyType,
  ): Promise<string | null>;
  /** Members with an active assignment of one of `roles` through that party. */
  findRoleHolders(
    contractId: string,
    partyType: EPartyType,
    roles: readonly ContractRole[],
  ): Promise<IRoleHolderRecord[]>;
  /**
   * Whether the member holds an active assignment on the contract through
   * their own company's party; any role, or one of `roles` when given.
   */
  holdsRole(
    contractId: string,
    companyUserId: string,
    roles?: readonly ContractRole[],
  ): Promise<boolean>;
  /** The company a member holds an active role through, on this contract. */
  findAssignedCompany(
    contractId: string,
    companyUserId: string,
  ): Promise<string | null>;
  /**
   * Of `contractIds`, those the reader still oversees: for a Company
   * Administrator, the contracts their company is a party to; for anyone
   * else, those they hold an active role on.
   */
  findVisibleContracts(
    reader: IContractReader,
    contractIds: string[],
  ): Promise<string[]>;
}
