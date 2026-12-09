import { Inject, Injectable } from '@nestjs/common';
import type {
  AssignableContractWorkspace,
  ContractRole,
} from '@contractflow/contracts-schema';
import {
  CONTRACT_NOTIFICATION_RECIPIENT_READER,
  type ContractSide,
  type IContractNotificationRecipientReader,
  type INotificationRecipient,
} from '../interfaces/contract-notification-recipient.interface';
import { WORKSPACE_ROLES } from './contract-workspace';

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

  /**
   * Where a named member (an assignee, the author of a decided item) can
   * open a record kept in `workspace`: that workspace if they hold a role in
   * it; for an HSE record, the Project workspace for site staff, who see
   * incidents there; otherwise null, and the link opens the contract.
   */
  async openingWorkspace(
    contractId: string,
    companyUserId: string,
    workspace: AssignableContractWorkspace,
  ): Promise<AssignableContractWorkspace | null> {
    const held = await this.reader.findHeldRoles(contractId, companyUserId);
    const holdsIn = (candidate: AssignableContractWorkspace) =>
      held.some((role) => WORKSPACE_ROLES[candidate].includes(role));
    if (holdsIn(workspace)) return workspace;
    if (workspace === 'hse' && holdsIn('project')) return 'project';
    return null;
  }

  /** One active member of a party company, such as the person given a role. */
  member(
    contractId: string,
    companyUserId: string,
  ): Promise<INotificationRecipient | null> {
    return this.reader.findMember(contractId, companyUserId);
  }
}
