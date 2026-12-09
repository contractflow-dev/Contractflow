import { describe, expect, it } from 'vitest';
import {
  CONTRACT_ACTIVITY_ACTIONS,
  EClientContractRole,
  EContractStatus,
  EContractorContractRole,
} from '@contractflow/contracts-schema';
import type { INotificationDispatchEntry } from '../interfaces/notification-persistence.interface';
import {
  NOTIFIED_ACTIONS,
  NOT_NOTIFIED_ACTIONS,
} from './notification-catalogue';

const entry = (
  action: string,
  changes: Record<string, unknown> = {},
): INotificationDispatchEntry => ({
  id: '01J00000000000000000000E01',
  contractId: '01J0000000000000000000C001',
  companyId: '01J0000000000000000000K001',
  actorUserId: '01J0000000000000000000M001',
  action,
  entityType: 'milestone',
  entityId: '01J0000000000000000000R001',
  workspace: 'project',
  summary: 'Something happened.',
  changes,
  metadata: {},
});

describe('the notification catalogue', () => {
  it('places every recorded action exactly once: notified or deliberately not', () => {
    const notified = Object.keys(NOTIFIED_ACTIONS);
    const all = [...notified, ...NOT_NOTIFIED_ACTIONS];
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual([...CONTRACT_ACTIVITY_ACTIONS].sort());
  });

  it('sends a submission to the client and its decision back to the contractor', () => {
    expect(NOTIFIED_ACTIONS['milestone.submitted']?.recipients).toEqual({
      kind: 'roles',
      side: 'client',
      roles: [EClientContractRole.CLIENT_PROJECT_MANAGER],
    });
    for (const action of [
      'milestone.approved',
      'milestone.partially_approved',
      'milestone.rejected',
      'variation.approved',
      'variation.rejected',
      'variation.information_requested',
    ] as const) {
      expect(NOTIFIED_ACTIONS[action]?.recipients, action).toEqual({
        kind: 'roles',
        side: 'contractor',
        roles: [EContractorContractRole.CONTRACTOR_PROJECT_LEAD],
      });
    }
    expect(
      NOTIFIED_ACTIONS['variation.second_approval_requested']?.recipients,
    ).toEqual({ kind: 'companyAdmins', side: 'client' });
    expect(NOTIFIED_ACTIONS['contract.role_assigned']?.recipients).toEqual({
      kind: 'target',
    });
    // A status change reaches everyone with a role, on both sides.
    expect(
      NOTIFIED_ACTIONS['contract.status_transitioned']?.recipients,
    ).toEqual({ kind: 'roles' });
  });

  it('sends finance work to the side that acts next, and decisions back', () => {
    const finance = [
      EClientContractRole.FINANCE_OFFICER,
      EClientContractRole.FINANCE_DIRECTOR,
    ];
    expect(NOTIFIED_ACTIONS['invoice.submitted']?.recipients).toEqual({
      kind: 'roles',
      side: 'client',
      roles: finance,
    });
    for (const action of ['invoice.certified', 'invoice.rejected'] as const) {
      expect(NOTIFIED_ACTIONS[action]?.recipients, action).toEqual({
        kind: 'roles',
        side: 'contractor',
        roles: finance,
      });
    }
    expect(NOTIFIED_ACTIONS['payment.recorded']?.recipients).toEqual({
      kind: 'roles',
      side: 'client',
      roles: [EClientContractRole.FINANCE_DIRECTOR],
    });
    // The member who recorded a payment hears how it was decided.
    const recorder = { kind: 'earlierActor', actions: ['payment.recorded'] };
    expect(NOTIFIED_ACTIONS['payment.approved']?.recipients).toEqual([
      { kind: 'roles', side: 'contractor', roles: finance },
      recorder,
    ]);
    expect(NOTIFIED_ACTIONS['payment.rejected']?.recipients).toEqual(recorder);
  });

  it('sends HSE work between the contractor’s HSE roles and the client’s HSE Manager', () => {
    const hse = [
      EClientContractRole.HSE_OFFICER,
      EClientContractRole.HSE_MANAGER,
    ];
    const contractorHse = { kind: 'roles', side: 'contractor', roles: hse };
    const clientManager = {
      kind: 'roles',
      side: 'client',
      roles: [EClientContractRole.HSE_MANAGER],
    };
    for (const action of [
      'incident.submitted_for_closure',
      'corrective_action.completed',
    ] as const) {
      expect(NOTIFIED_ACTIONS[action]?.recipients, action).toEqual(
        clientManager,
      );
    }
    for (const action of [
      'incident.closed',
      'incident.returned',
      'corrective_action.verified',
      'corrective_action.returned',
    ] as const) {
      expect(NOTIFIED_ACTIONS[action]?.recipients, action).toEqual(
        contractorHse,
      );
    }
    // The member assigned the action hears too.
    expect(NOTIFIED_ACTIONS['corrective_action.raised']?.recipients).toEqual([
      contractorHse,
      { kind: 'target', key: 'assignedToCompanyUserId' },
    ]);
    expect(NOTIFIED_ACTIONS['inspection.completed']?.recipients).toEqual({
      kind: 'roles',
      side: 'other',
      roles: hse,
    });
  });

  it('tells the inviting company’s administrators how an invitation was answered', () => {
    for (const action of [
      'contract.party_invitation_accepted',
      'contract.party_invitation_rejected',
    ] as const) {
      expect(NOTIFIED_ACTIONS[action]?.recipients, action).toEqual({
        kind: 'companyAdmins',
        side: 'other',
      });
    }
  });

  it('notifies nothing for daily logs, drafts, downloads or losing access', () => {
    for (const action of [
      'site_log.submitted',
      'variation.created',
      'document.downloaded',
      'contract.deleted',
      'contract.role_revoked',
    ] as const) {
      expect(NOTIFIED_ACTIONS[action], action).toBeUndefined();
    }
  });

  it('builds titles from the contract reference only', () => {
    for (const [action, rule] of Object.entries(NOTIFIED_ACTIONS)) {
      const title = rule!.title('CTR-014', entry(action));
      expect(title, action).toContain('CTR-014');
      expect(title, action).not.toContain('Something happened');
      expect(title.length, action).toBeLessThanOrEqual(255);
    }
  });

  it('names the new status of a contract, and never its reason', () => {
    const rule = NOTIFIED_ACTIONS['contract.status_transitioned']!;
    expect(
      rule.title(
        'CTR-014',
        entry('contract.status_transitioned', {
          before: null,
          after: {
            fromStatus: EContractStatus.ACTIVE,
            toStatus: EContractStatus.SUSPENDED,
            reason: 'Unpaid invoices',
          },
        }),
      ),
    ).toBe('CTR-014 is now suspended');
    expect(
      rule.title('CTR-014', entry('contract.status_transitioned', {})),
    ).toBe('CTR-014 changed status');
  });
});
