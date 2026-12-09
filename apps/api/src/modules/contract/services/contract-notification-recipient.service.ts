import { Inject, Injectable } from '@nestjs/common';
import type { ContractRole } from '@contractflow/contracts-schema';
import {
  CONTRACT_NOTIFICATION_RECIPIENT_READER,
  type ContractSide,
  type IContractNotificationRecipientReader,
  type INotificationRecipient,
} from '../interfaces/contract-notification-recipient.interface';

export type { ContractSide, INotificationRecipient };

/**
 * Lets the notification dispatcher ask who should hear about an action on a
 * contract, without reading contract or role tables itself. Only the server
 * calls it, with ids taken from committed activity entries; it is never
 * reached from a request.
 */
@Injectable()
export class ContractNotificationRecipientService {
  constructor(
    @Inject(CONTRACT_NOTIFICATION_RECIPIENT_READER)
    private readonly reader: IContractNotificationRecipientReader,
  ) {}

  /** The reference shown in a notification; null if the contract is archived. */
  contractReference(contractId: string): Promise<string | null> {
    return this.reader.findContractReference(contractId);
  }

  /** Active members holding one of `roles` on `side` (or any role, either side). */
  roleHolders(
    contractId: string,
    side?: ContractSide,
    roles?: readonly ContractRole[],
  ): Promise<INotificationRecipient[]> {
    return this.reader.findRoleHolders(contractId, side, roles);
  }

  /** Company Administrators of the party company on `side`. */
  companyAdmins(
    contractId: string,
    side: ContractSide,
  ): Promise<INotificationRecipient[]> {
    return this.reader.findCompanyAdmins(contractId, side);
  }

  /** One active member of a party company, such as the person given a role. */
  member(
    contractId: string,
    companyUserId: string,
  ): Promise<INotificationRecipient | null> {
    return this.reader.findMember(contractId, companyUserId);
  }
}
