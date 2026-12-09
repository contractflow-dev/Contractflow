import type { ContractRole } from '@contractflow/contracts-schema';

/** Injection token for the reads that decide who hears about an action. */
export const CONTRACT_NOTIFICATION_RECIPIENT_READER = Symbol(
  'CONTRACT_NOTIFICATION_RECIPIENT_READER',
);

/** Which party's people: the client (awarding) or the contractor (awarded). */
export type ContractSide = 'client' | 'contractor';

/** A person to notify, as the member of the company they are notified in. */
export interface INotificationRecipient {
  userId: string;
  companyId: string;
  companyUserId: string;
}

/**
 * Who may hear about something on a contract. Every read returns only active
 * members (`status` active, not left) of a company that is a party to the
 * contract, and only for a contract that isn't archived. Implemented by
 * `ContractNotificationRecipientRepository`.
 */
export interface IContractNotificationRecipientReader {
  /** The contract's reference number, or null if it is missing or archived. */
  findContractReference(contractId: string): Promise<string | null>;

  /**
   * Members holding an active role on the contract through a party on
   * `side` (or either party when `side` is undefined), limited to `roles`
   * when given.
   */
  findRoleHolders(
    contractId: string,
    side: ContractSide | undefined,
    roles: readonly ContractRole[] | undefined,
  ): Promise<INotificationRecipient[]>;

  /** Company Administrators of the company that is the contract's `side`. */
  findCompanyAdmins(
    contractId: string,
    side: ContractSide,
  ): Promise<INotificationRecipient[]>;

  /** One member, if active and their company is a party to the contract. */
  findMember(
    contractId: string,
    companyUserId: string,
  ): Promise<INotificationRecipient | null>;

  /** The roles the member holds on the contract, through their company's party. */
  findHeldRoles(
    contractId: string,
    companyUserId: string,
  ): Promise<ContractRole[]>;
}
