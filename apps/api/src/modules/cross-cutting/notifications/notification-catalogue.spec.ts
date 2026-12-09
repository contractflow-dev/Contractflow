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
