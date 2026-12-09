import {
  EClientContractRole,
  EContractStatus,
  EContractorContractRole,
  type ContractActivityAction,
  type ContractRole,
} from '@contractflow/contracts-schema';
import type { ContractSide } from '../../contract/services/contract-notification-recipient.service';
import type { INotificationDispatchEntry } from '../interfaces/notification-persistence.interface';

/** Who hears about an action. The person who acted is always left out. */
export type NotificationRecipientRule =
  /** Members with one of `roles` (any role if omitted) on `side` (both if omitted). */
  | { kind: 'roles'; side?: ContractSide; roles?: readonly ContractRole[] }
  /** The Company Administrators of the party on `side`. */
  | { kind: 'companyAdmins'; side: ContractSide }
  /** The member the entry names in `metadata.targetCompanyUserId`. */
  | { kind: 'target' };

export interface NotificationRule {
  recipients: NotificationRecipientRule;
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
 * "What notifies whom"). Stage 1 covers the Project workspace and the
 * contract-wide rows; the rest are in `NOT_NOTIFIED_ACTIONS` until their
 * stage.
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
};

/**
 * Every other recorded action, on purpose. A test checks that the two lists
 * together cover `CONTRACT_ACTIVITY_ACTIONS` exactly, so a new action must be
 * placed in one of them.
 */
export const NOT_NOTIFIED_ACTIONS: readonly ContractActivityAction[] = [
  // Need no one's action, or are frequent (decision 8).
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
  // Stage 3: party invitations.
  'contract.party_invitation_created',
  'contract.party_invitation_revoked',
  'contract.party_invitation_accepted',
  'contract.party_invitation_rejected',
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
  // Stage 3: Finance.
  'invoice.created',
  'invoice.updated',
  'invoice.draft_discarded',
  'invoice.submitted',
  'invoice.certified',
  'invoice.rejected',
  'payment.recorded',
  'payment.approved',
  'payment.rejected',
  'payment.cancelled',
  'payment.receipt_confirmed',
  // Stage 3: HSE.
  'incident.reported',
  'incident.updated',
  'incident.people_updated',
  'incident.investigation_started',
  'incident.submitted_for_closure',
  'incident.closed',
  'incident.returned',
  'corrective_action.raised',
  'corrective_action.completed',
  'corrective_action.verified',
  'corrective_action.returned',
  'corrective_action.cancelled',
  'inspection.scheduled',
  'inspection.updated',
  'inspection.started',
  'inspection.finding_recorded',
  'inspection.finding_updated',
  'inspection.finding_removed',
  'inspection.completed',
  'inspection.cancelled',
];
