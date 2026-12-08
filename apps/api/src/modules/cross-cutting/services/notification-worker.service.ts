import { Inject, Injectable } from '@nestjs/common';
import type { NotificationSubject } from '@contractflow/contracts-schema';
import { ContractRecipientsService } from '../../contract/services/contract-recipients.service';
import { CompanyMemberDirectoryService } from '../../identity/services/company/company-member-directory.service';
import {
  NOTIFICATION_WORKER_UNIT_OF_WORK,
  type INewNotification,
  type INotificationWorkerContext,
  type INotificationWorkerUnitOfWork,
  type IPendingActivity,
} from '../interfaces/notification-persistence.interface';
import {
  NOTIFICATION_RULES,
  NOTIFIED_ACTIONS,
  notificationBody,
  notificationSubject,
  type NotificationRule,
} from './notification.rules';

/** Activity entries turned into notifications per transaction. */
export const NOTIFICATION_BATCH_SIZE = 100;

interface Candidate {
  companyUserId: string;
  companyId: string;
}

/** A recipient, and the workspace the record opens in for them. */
interface Recipient extends Candidate {
  opensIn: IPendingActivity['workspace'];
}

/**
 * Turns committed contract activity into notifications. Each run, in one
 * transaction: take the worker lock (or stop, when another instance has
 * it), read the activity entries not yet handled, work out each one's
 * recipients by `NOTIFICATION_RULES`, add their notifications and mark the
 * entries handled. A rolled-back change never wrote its activity entry, so
 * it is never notified.
 */
@Injectable()
export class NotificationWorkerService {
  constructor(
    @Inject(NOTIFICATION_WORKER_UNIT_OF_WORK)
    private readonly unitOfWork: INotificationWorkerUnitOfWork,
    private readonly contracts: ContractRecipientsService,
    private readonly members: CompanyMemberDirectoryService,
  ) {}

  /**
   * One batch. Returns how many activity entries it handled, or null when
   * another instance holds the lock.
   */
  async runOnce(limit = NOTIFICATION_BATCH_SIZE): Promise<number | null> {
    return this.unitOfWork.execute(async (context) => {
      if (!(await context.tryLock())) return null;
      const pending = await context.findPending(NOTIFIED_ACTIONS, limit);
      const notifications: INewNotification[] = [];
      for (const entry of pending) {
        notifications.push(...(await this.notificationsFor(context, entry)));
      }
      await context.insert(notifications);
      await context.markProcessed(pending.map(({ id }) => id));
      return pending.length;
    });
  }

  private async notificationsFor(
    context: INotificationWorkerContext,
    entry: IPendingActivity,
  ): Promise<INewNotification[]> {
    const rule = NOTIFICATION_RULES[entry.action];
    if (!rule) return [];
    const contract = await this.contracts.findContract(entry.contractId);
    // No one is asked to work on an archived contract.
    if (!contract || contract.archived) return [];

    const recipients = await this.recipients(context, entry, rule);
    const subject = notificationSubject(entry);
    const body = notificationBody(contract.referenceNumber, entry.summary);
    return recipients.map((recipient) => ({
      companyId: recipient.companyId,
      recipientCompanyUserId: recipient.companyUserId,
      contractId: entry.contractId,
      contractReference: contract.referenceNumber,
      sourceActivityId: entry.id,
      action: entry.action,
      title: rule.title,
      body,
      needsAction: rule.needsAction,
      subject: opensIn(subject, recipient.opensIn),
    }));
  }

  /**
   * Who the rule names, less the member who acted, members no longer
   * active, and (unless the rule names their role, or they act as Company
   * Administrators) members who no longer hold a role that lets them open
   * the record.
   */
  private async recipients(
    context: INotificationWorkerContext,
    entry: IPendingActivity,
    rule: NotificationRule,
  ): Promise<Recipient[]> {
    const { recipients } = rule;
    let candidates: Candidate[] = [];
    let checkRole = true;
    switch (recipients.kind) {
      case 'role':
        candidates = await this.contracts.findRoleHolders(
          entry.contractId,
          recipients.partyType,
          recipients.roles,
        );
        // They hold the role the rule names.
        checkRole = false;
        break;
      case 'company_admins': {
        const companyId = await this.contracts.findPartyCompany(
          entry.contractId,
          recipients.partyType,
        );
        candidates = companyId
          ? (await this.members.findActiveAdminIds(companyId)).map(
              (companyUserId) => ({ companyUserId, companyId }),
            )
          : [];
        // Company Administrators act through oversight, without a role.
        checkRole = false;
        break;
      }
      case 'earlier_actor': {
        const actor = await context.findEarlierActor(entry, recipients.actions);
        candidates = actor ? [actor] : [];
        break;
      }
      case 'named_member': {
        const value = entry.metadata?.[recipients.metadataKey];
        const companyId =
          typeof value === 'string' && value
            ? await this.contracts.findAssignedCompany(entry.contractId, value)
            : null;
        candidates =
          companyId && typeof value === 'string'
            ? [{ companyUserId: value, companyId }]
            : [];
        break;
      }
    }

    const unique = new Map<string, Candidate>();
    for (const candidate of candidates) {
      if (candidate.companyUserId !== entry.actorCompanyUserId) {
        unique.set(candidate.companyUserId, candidate);
      }
    }
    const result: Recipient[] = [];
    for (const [companyId, group] of groupByCompany([...unique.values()])) {
      const active = new Set(
        await this.members.findActiveMemberIds(
          companyId,
          group.map(({ companyUserId }) => companyUserId),
        ),
      );
      for (const candidate of group) {
        if (!active.has(candidate.companyUserId)) continue;
        if (!checkRole) {
          result.push({ ...candidate, opensIn: entry.workspace });
          continue;
        }
        const workspace = await this.workspaceHeld(entry, candidate);
        if (workspace !== undefined) {
          result.push({ ...candidate, opensIn: workspace });
        }
      }
    }
    return result;
  }

  /**
   * The workspace the member holds a role in that opens the entry's record,
   * or undefined when none does. An HSE record also opens in the Project
   * workspace, for site staff.
   */
  private async workspaceHeld(
    entry: IPendingActivity,
    candidate: Candidate,
  ): Promise<IPendingActivity['workspace'] | undefined> {
    const workspaces: Array<IPendingActivity['workspace']> =
      entry.workspace === 'hse' ? ['hse', 'project'] : [entry.workspace];
    for (const workspace of workspaces) {
      if (
        await this.contracts.holdsWorkspaceRole(
          entry.contractId,
          candidate.companyUserId,
          workspace,
        )
      ) {
        return workspace;
      }
    }
    return undefined;
  }
}

/**
 * Where an HSE record opens for the recipient. Site staff (Project roles)
 * report incidents and are assigned corrective actions, and see them in the
 * Project workspace.
 */
function opensIn(
  subject: NotificationSubject | null,
  workspace: IPendingActivity['workspace'],
): NotificationSubject | null {
  if (
    workspace === 'project' &&
    (subject?.type === 'incident' || subject?.type === 'corrective_action')
  ) {
    return { ...subject, workspace };
  }
  return subject;
}

function groupByCompany(candidates: Candidate[]): Map<string, Candidate[]> {
  const groups = new Map<string, Candidate[]>();
  for (const candidate of candidates) {
    const group = groups.get(candidate.companyId) ?? [];
    group.push(candidate);
    groups.set(candidate.companyId, group);
  }
  return groups;
}
