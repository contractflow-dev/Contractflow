import {
  EClientContractRole,
  EContractorContractRole,
  EPartyType,
  type ContractRole,
  type NotificationSubject,
} from '@contractflow/contracts-schema';

/** Who a notification goes to. */
export type NotificationRecipients =
  /** Members holding one of `roles` through the contract's party of `partyType`. */
  | { kind: 'role'; partyType: EPartyType; roles: readonly ContractRole[] }
  /** The Company Administrators of the company that is that party. */
  | { kind: 'company_admins'; partyType: EPartyType }
  /** Whoever did the latest of `actions` on the same record before this. */
  | { kind: 'earlier_actor'; actions: readonly string[] }
  /** The member whose id the activity entry names under `metadataKey`. */
  | { kind: 'named_member'; metadataKey: string };

export interface NotificationRule {
  /** The recipient has to act, not just know. */
  needsAction: boolean;
  title: string;
  recipients: NotificationRecipients;
}

const CLIENT_PM = {
  kind: 'role',
  partyType: EPartyType.AWARDING,
  roles: [EClientContractRole.CLIENT_PROJECT_MANAGER],
} as const;
const CLIENT_FINANCE = {
  kind: 'role',
  partyType: EPartyType.AWARDING,
  roles: [
    EClientContractRole.FINANCE_OFFICER,
    EClientContractRole.FINANCE_DIRECTOR,
  ],
} as const;
const CLIENT_FINANCE_DIRECTOR = {
  kind: 'role',
  partyType: EPartyType.AWARDING,
  roles: [EClientContractRole.FINANCE_DIRECTOR],
} as const;
const CONTRACTOR_FINANCE = {
  kind: 'role',
  partyType: EPartyType.AWARDED,
  roles: [
    EContractorContractRole.FINANCE_OFFICER,
    EContractorContractRole.FINANCE_DIRECTOR,
  ],
} as const;
const CLIENT_HSE_MANAGER = {
  kind: 'role',
  partyType: EPartyType.AWARDING,
  roles: [EClientContractRole.HSE_MANAGER],
} as const;

const submitterOf = (...actions: string[]) =>
  ({ kind: 'earlier_actor', actions }) as const;

const MILESTONE_SUBMITTER = submitterOf(
  'milestone.submitted',
  'milestone.resubmitted',
);
const VARIATION_SUBMITTER = submitterOf(
  'variation.submitted',
  'variation.resubmitted',
);
const ACTION_COMPLETER = submitterOf('corrective_action.completed');

/**
 * Which contract activity tells whom. Every recipient must still be an
 * active member who holds a role on the contract through their own party,
 * and the member who acted is never told about their own action.
 */
export const NOTIFICATION_RULES: Readonly<Record<string, NotificationRule>> = {
  // Needs action: in the app now, and by email in phase 2.
  'milestone.submitted': {
    needsAction: true,
    title: 'Milestone submitted for your review',
    recipients: CLIENT_PM,
  },
  'milestone.resubmitted': {
    needsAction: true,
    title: 'Milestone resubmitted for your review',
    recipients: CLIENT_PM,
  },
  'variation.submitted': {
    needsAction: true,
    title: 'Variation submitted for your review',
    recipients: CLIENT_PM,
  },
  'variation.resubmitted': {
    needsAction: true,
    title: 'Variation resubmitted for your review',
    recipients: CLIENT_PM,
  },
  'variation.second_approval_requested': {
    needsAction: true,
    title: 'Variation needs your second approval',
    recipients: { kind: 'company_admins', partyType: EPartyType.AWARDING },
  },
  'variation.information_requested': {
    needsAction: true,
    title: 'More information is needed on your variation',
    recipients: VARIATION_SUBMITTER,
  },
  'invoice.submitted': {
    needsAction: true,
    title: 'Invoice submitted for certification',
    recipients: CLIENT_FINANCE,
  },
  'payment.recorded': {
    needsAction: true,
    title: 'Payment waiting for your approval',
    recipients: CLIENT_FINANCE_DIRECTOR,
  },
  'payment.approved': {
    needsAction: true,
    title: 'Payment approved: confirm when it’s received',
    recipients: CONTRACTOR_FINANCE,
  },
  'incident.submitted_for_closure': {
    needsAction: true,
    title: 'Incident submitted for closure',
    recipients: CLIENT_HSE_MANAGER,
  },
  'corrective_action.raised': {
    needsAction: true,
    title: 'Corrective action assigned to you',
    recipients: {
      kind: 'named_member',
      metadataKey: 'assignedToCompanyUserId',
    },
  },
  'corrective_action.returned': {
    needsAction: true,
    title: 'Corrective action returned to you',
    recipients: ACTION_COMPLETER,
  },
  'corrective_action.completed': {
    needsAction: true,
    title: 'Corrective action completed: verify it',
    recipients: CLIENT_HSE_MANAGER,
  },

  // Outcomes of what the recipient submitted: in the app only.
  'milestone.approved': {
    needsAction: false,
    title: 'Your milestone submission was approved',
    recipients: MILESTONE_SUBMITTER,
  },
  'milestone.partially_approved': {
    needsAction: false,
    title: 'Your milestone submission was partly approved',
    recipients: MILESTONE_SUBMITTER,
  },
  'milestone.rejected': {
    needsAction: false,
    title: 'Your milestone submission was rejected',
    recipients: MILESTONE_SUBMITTER,
  },
  'variation.approved': {
    needsAction: false,
    title: 'Your variation was approved',
    recipients: VARIATION_SUBMITTER,
  },
  'variation.rejected': {
    needsAction: false,
    title: 'Your variation was rejected',
    recipients: VARIATION_SUBMITTER,
  },
  'invoice.certified': {
    needsAction: false,
    title: 'Your invoice was certified',
    recipients: submitterOf('invoice.submitted'),
  },
  'invoice.rejected': {
    needsAction: false,
    title: 'Your invoice was rejected',
    recipients: submitterOf('invoice.submitted'),
  },
  'payment.rejected': {
    needsAction: false,
    title: 'A payment you recorded was rejected',
    recipients: submitterOf('payment.recorded'),
  },
  'incident.returned': {
    needsAction: false,
    title: 'An incident was returned to the investigation',
    recipients: submitterOf('incident.submitted_for_closure'),
  },
  'corrective_action.verified': {
    needsAction: false,
    title: 'Your corrective action was verified',
    recipients: ACTION_COMPLETER,
  },
};

export const NOTIFIED_ACTIONS: readonly string[] =
  Object.keys(NOTIFICATION_RULES);

/** What an activity entry is about, for a link; null when it can't say. */
export function notificationSubject(entry: {
  entityType: string;
  entityId: string;
  metadata: Record<string, unknown> | null;
}): NotificationSubject | null {
  const text = (key: string): string | null => {
    const value = entry.metadata?.[key];
    return typeof value === 'string' && value ? value : null;
  };
  const id = entry.entityId;
  switch (entry.entityType) {
    case 'milestone':
      return { type: 'milestone', id };
    case 'contract_variation':
      return { type: 'variation', id };
    case 'invoice':
      return { type: 'invoice', id };
    case 'payment':
      return { type: 'payment', id, invoiceId: text('invoiceId') };
    // The worker sets where each recipient opens it.
    case 'incident':
      return { type: 'incident', id, workspace: 'hse' };
    case 'hse_corrective_action':
      return {
        type: 'corrective_action',
        id,
        incidentId: text('incidentId'),
        inspectionId: text('inspectionId'),
        workspace: 'hse',
      };
    default:
      return null;
  }
}

/** The body: the contract, then what happened as the activity recorded it. */
export function notificationBody(
  contractReference: string,
  summary: string,
): string {
  const body = `${contractReference} · ${summary}`.trim();
  return body.length <= 600 ? body : `${body.slice(0, 599).trimEnd()}…`;
}
