import {
  EClientContractRole,
  EContractStatus,
  EContractorContractRole,
  type ContractActivityAction,
  type ContractRole,
} from '@contractflow/contracts-schema';
import type { ContractSide } from '../../contract/services/contract-notification-recipient.service';
import type { INotificationDispatchEntry } from '../interfaces/notification-persistence.interface';

/**
 * A party: the client or the contractor, or `other`, the party that isn't
 * the acting company (whoever ran an inspection, or sent an invitation).
 */
export type NotificationSide = ContractSide | 'other';

/** Who hears about an action. The person who acted is always left out. */
export type NotificationRecipientRule =
  /** Members with one of `roles` (any role if omitted) on `side` (both if omitted). */
  | { kind: 'roles'; side?: NotificationSide; roles?: readonly ContractRole[] }
  /** The Company Administrators of the party on `side`. */
  | { kind: 'companyAdmins'; side: NotificationSide }
  /**
   * The member the entry names in `metadata[key]` (`targetCompanyUserId` if
   * omitted), such as the person given a role or assigned an action.
   */
  | { kind: 'target'; key?: string }
  /**
   * Whoever last did one of `actions` to the same record, such as the
   * member who recorded a payment that has now been decided.
   */
  | { kind: 'earlierActor'; actions: readonly ContractActivityAction[] };

export interface NotificationRule {
  /** One rule, or several whose people are combined. */
  recipients: NotificationRecipientRule | readonly NotificationRecipientRule[];
  /**
   * Fixed wording with the contract reference only. The body is the entry's
   * own system-written summary; neither ever holds a reason or other text a
   * person typed.
   */
  title: (reference: string, entry: INotificationDispatchEntry) => string;
}

const CLIENT_PROJECT_MANAGER: NotificationRecipientRule = {
  kind: 'roles',
  side: 'client',
  roles: [EClientContractRole.CLIENT_PROJECT_MANAGER],
};
const CONTRACTOR_PROJECT_LEAD: NotificationRecipientRule = {
  kind: 'roles',
  side: 'contractor',
  roles: [EContractorContractRole.CONTRACTOR_PROJECT_LEAD],
};

const FINANCE_ROLES: readonly ContractRole[] = [
  EClientContractRole.FINANCE_OFFICER,
  EClientContractRole.FINANCE_DIRECTOR,
];
const HSE_ROLES: readonly ContractRole[] = [
  EClientContractRole.HSE_OFFICER,
  EClientContractRole.HSE_MANAGER,
];
const CLIENT_FINANCE: NotificationRecipientRule = {
  kind: 'roles',
  side: 'client',
  roles: FINANCE_ROLES,
};
const CONTRACTOR_FINANCE: NotificationRecipientRule = {
  kind: 'roles',
  side: 'contractor',
  roles: FINANCE_ROLES,
};
const CLIENT_FINANCE_DIRECTOR: NotificationRecipientRule = {
  kind: 'roles',
  side: 'client',
  roles: [EClientContractRole.FINANCE_DIRECTOR],
};
const PAYMENT_RECORDER: NotificationRecipientRule = {
  kind: 'earlierActor',
  actions: ['payment.recorded'],
};
const CONTRACTOR_HSE: NotificationRecipientRule = {
  kind: 'roles',
  side: 'contractor',
  roles: HSE_ROLES,
};
const CLIENT_HSE_MANAGER: NotificationRecipientRule = {
  kind: 'roles',
  side: 'client',
  roles: [EClientContractRole.HSE_MANAGER],
};

const STATUS_WORDS: Record<EContractStatus, string> = {
  [EContractStatus.DRAFT]: 'back in draft',
  [EContractStatus.ACTIVE]: 'active',
  [EContractStatus.SUSPENDED]: 'suspended',
  [EContractStatus.DEFECTS_LIABILITY]: 'in its defects liability period',
  [EContractStatus.COMPLETED]: 'completed',
};

function toStatus(entry: INotificationDispatchEntry): string | undefined {
  const after = entry.changes?.after as Record<string, unknown> | undefined;
  const value = after?.toStatus;
  return typeof value === 'string' && value in STATUS_WORDS
    ? STATUS_WORDS[value as EContractStatus]
    : undefined;
}

/**
 * The actions that notify someone, and whom (docs/NOTIFICATIONS_IMPLEMENTATION.md,
 * "What notifies whom"): the Project, Finance and HSE workspaces and the
 * contract-wide rows.
 */
export const NOTIFIED_ACTIONS: Partial<
  Record<ContractActivityAction, NotificationRule>
> = {
  'milestone.submitted': {
    recipients: CLIENT_PROJECT_MANAGER,
    title: (ref) => `${ref}: A milestone is waiting for your approval`,
  },
  'milestone.resubmitted': {
    recipients: CLIENT_PROJECT_MANAGER,
    title: (ref) => `${ref}: A milestone was resubmitted for your approval`,
  },
  'milestone.approved': {
    recipients: CONTRACTOR_PROJECT_LEAD,
    title: (ref) => `${ref}: A milestone was approved`,
  },
  'milestone.partially_approved': {
    recipients: CONTRACTOR_PROJECT_LEAD,
    title: (ref) => `${ref}: A milestone was partly approved`,
  },
  'milestone.rejected': {
    recipients: CONTRACTOR_PROJECT_LEAD,
    title: (ref) => `${ref}: A milestone was rejected`,
  },
  'stage.status_changed': {
    recipients: CONTRACTOR_PROJECT_LEAD,
    title: (ref) => `${ref}: A stage's status changed`,
  },
  'variation.submitted': {
    recipients: CLIENT_PROJECT_MANAGER,
    title: (ref) => `${ref}: A variation is waiting for your review`,
  },
  'variation.resubmitted': {
    recipients: CLIENT_PROJECT_MANAGER,
    title: (ref) => `${ref}: A variation was resubmitted for your review`,
  },
  'variation.withdrawn': {
    recipients: CLIENT_PROJECT_MANAGER,
    title: (ref) => `${ref}: A variation was withdrawn`,
  },
  'variation.information_requested': {
    recipients: CONTRACTOR_PROJECT_LEAD,
    title: (ref) => `${ref}: More information was requested on a variation`,
  },
  'variation.approved': {
    recipients: CONTRACTOR_PROJECT_LEAD,
    title: (ref) => `${ref}: A variation was approved`,
  },
  'variation.rejected': {
    recipients: CONTRACTOR_PROJECT_LEAD,
    title: (ref) => `${ref}: A variation was rejected`,
  },
  'variation.second_approval_requested': {
    recipients: { kind: 'companyAdmins', side: 'client' },
    title: (ref) => `${ref}: A variation needs your second approval`,
  },
  'contract.status_transitioned': {
    recipients: { kind: 'roles' },
    title: (ref, entry) => {
      const status = toStatus(entry);
      return status ? `${ref} is now ${status}` : `${ref} changed status`;
    },
  },
  'contract.role_assigned': {
    recipients: { kind: 'target' },
    title: (ref) => `You have a new role on ${ref}`,
  },
  // The invited company answers; the inviting company's administrators hear.
  'contract.party_invitation_accepted': {
    recipients: { kind: 'companyAdmins', side: 'other' },
    title: (ref) => `${ref}: Your contract invitation was accepted`,
  },
  'contract.party_invitation_rejected': {
    recipients: { kind: 'companyAdmins', side: 'other' },
    title: (ref) => `${ref}: Your contract invitation was declined`,
  },

  // Finance workspace.
  'invoice.submitted': {
    recipients: CLIENT_FINANCE,
    title: (ref) => `${ref}: An invoice is waiting for certification`,
  },
  'invoice.certified': {
    recipients: CONTRACTOR_FINANCE,
    title: (ref) => `${ref}: An invoice was certified`,
  },
  'invoice.rejected': {
    recipients: CONTRACTOR_FINANCE,
    title: (ref) => `${ref}: An invoice was rejected`,
  },
  'payment.recorded': {
    recipients: CLIENT_FINANCE_DIRECTOR,
    title: (ref) => `${ref}: A payment is waiting for your approval`,
  },
  'payment.approved': {
    recipients: [CONTRACTOR_FINANCE, PAYMENT_RECORDER],
    title: (ref) => `${ref}: A payment was approved`,
  },
  'payment.rejected': {
    recipients: PAYMENT_RECORDER,
    title: (ref) => `${ref}: A payment was rejected`,
  },
  'payment.receipt_confirmed': {
    recipients: CLIENT_FINANCE,
    title: (ref) => `${ref}: The contractor confirmed receiving a payment`,
  },

  // HSE workspace.
  'incident.reported': {
    recipients: [CONTRACTOR_HSE, CLIENT_HSE_MANAGER],
    title: (ref) => `${ref}: An incident was reported`,
  },
  'incident.submitted_for_closure': {
    recipients: CLIENT_HSE_MANAGER,
    title: (ref) => `${ref}: An incident is waiting for closure`,
  },
  'incident.closed': {
    recipients: CONTRACTOR_HSE,
    title: (ref) => `${ref}: An incident was closed`,
  },
  'incident.returned': {
    recipients: CONTRACTOR_HSE,
    title: (ref) => `${ref}: An incident was returned to the investigation`,
  },
  // The member assigned the action may hold only a Project role (site
  // staff); the dispatcher opens it in the workspace they can enter.
  'corrective_action.raised': {
    recipients: [
      CONTRACTOR_HSE,
      { kind: 'target', key: 'assignedToCompanyUserId' },
    ],
    title: (ref) => `${ref}: A corrective action was raised`,
  },
  'corrective_action.completed': {
    recipients: CLIENT_HSE_MANAGER,
    title: (ref) => `${ref}: A corrective action is waiting for verification`,
  },
  'corrective_action.verified': {
    recipients: CONTRACTOR_HSE,
    title: (ref) => `${ref}: A corrective action was verified`,
  },
  'corrective_action.returned': {
    recipients: CONTRACTOR_HSE,
    title: (ref) => `${ref}: A corrective action was returned`,
  },
  // Either side runs inspections; the other side hears.
  'inspection.completed': {
    recipients: { kind: 'roles', side: 'other', roles: HSE_ROLES },
    title: (ref) => `${ref}: An inspection was completed`,
  },
};

/**
 * Every other recorded action, on purpose. A test checks that the two lists
 * together cover `CONTRACT_ACTIVITY_ACTIONS` exactly, so a new action must be
 * placed in one of them.
 */
export const NOT_NOTIFIED_ACTIONS: readonly ContractActivityAction[] = [
  // Need no one's action, or are frequent (decision 8).
  'contract.created',
  'contract.updated',
  'contract.workspaces_added',
  'contract.workspaces_removed',
  'contract.restored',
  'contract.site_created',
  'contract.site_updated',
  'contract.signatory_recorded',
  'contract.role_invitation_created',
  'contract.role_invitation_revoked',
  'contract.workspace_admin_granted',
  'contract.workspace_admin_revoked',
  'contract.value_adjusted',
  'contract.end_date_revised',
  // Archiving ends everyone's access; losing a role ends the reader's own,
  // so the notification would be hidden at once (decision 6).
  'contract.deleted',
  'contract.role_revoked',
  // No longer written.
  'contract.subcontract_created',
  // The invited company is emailed; a withdrawn invitation needs no one.
  'contract.party_invitation_created',
  'contract.party_invitation_revoked',
  'document.upload_initiated',
  'document.upload_completed',
  'document.upload_failed',
  'document.version_added',
  'document.downloaded',
  'document.deleted',
  'stage.created',
  'stage.updated',
  'stage.applicability_changed',
  'stage.completed',
  'milestone.created',
  'milestone.updated',
  'milestone.started',
  'milestone.evidence_attached',
  'milestone.outstanding_items_updated',
  'milestone.completed',
  'variation.created',
  'variation.updated',
  'variation.review_started',
  'site_log.created',
  'site_log.updated',
  'site_log.draft_discarded',
  'site_log.submitted',
  'site_log.correction_started',
  'site_log.corrected',
  // Drafts and cancellations need no one's action.
  'invoice.created',
  'invoice.updated',
  'invoice.draft_discarded',
  'payment.cancelled',
  // Investigation steps and inspection progress need no one's action.
  'incident.updated',
  'incident.people_updated',
  'incident.investigation_started',
  'corrective_action.cancelled',
  'inspection.scheduled',
  'inspection.updated',
  'inspection.started',
  'inspection.finding_recorded',
  'inspection.finding_updated',
  'inspection.finding_removed',
  'inspection.cancelled',
];
