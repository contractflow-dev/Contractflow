import { CONTRACT_ACTIVITY_ACTIONS } from '@contractflow/contracts-schema';
import { describe, expect, it } from 'vitest';
import {
  NOTIFICATION_RULES,
  NOTIFIED_ACTIONS,
  notificationBody,
  notificationSubject,
} from './notification.rules';

describe('notification rules', () => {
  it('only notify actions the services write', () => {
    const known = new Set<string>(CONTRACT_ACTIVITY_ACTIONS);
    expect(NOTIFIED_ACTIONS.filter((action) => !known.has(action))).toEqual([]);
  });

  it('ask for action only where someone must act', () => {
    const needsAction = NOTIFIED_ACTIONS.filter(
      (action) => NOTIFICATION_RULES[action].needsAction,
    );
    expect(needsAction).toEqual([
      'milestone.submitted',
      'milestone.resubmitted',
      'variation.submitted',
      'variation.resubmitted',
      'variation.second_approval_requested',
      'variation.information_requested',
      'invoice.submitted',
      'payment.recorded',
      'payment.approved',
      'incident.submitted_for_closure',
      'corrective_action.raised',
      'corrective_action.returned',
      'corrective_action.completed',
    ]);
  });

  it('link each record type, with what a payment or corrective action belongs to', () => {
    expect(
      notificationSubject({
        entityType: 'payment',
        entityId: 'pay-1',
        metadata: { invoiceId: 'inv-1' },
      }),
    ).toEqual({ type: 'payment', id: 'pay-1', invoiceId: 'inv-1' });
    expect(
      notificationSubject({
        entityType: 'hse_corrective_action',
        entityId: 'ca-1',
        metadata: { inspectionId: 'ins-1' },
      }),
    ).toEqual({
      type: 'corrective_action',
      id: 'ca-1',
      incidentId: null,
      inspectionId: 'ins-1',
      workspace: 'hse',
    });
    expect(
      notificationSubject({
        entityType: 'contract_variation',
        entityId: 'v-1',
        metadata: null,
      }),
    ).toEqual({ type: 'variation', id: 'v-1' });
    expect(
      notificationSubject({
        entityType: 'other',
        entityId: 'x',
        metadata: null,
      }),
    ).toBeNull();
  });

  it('start the body with the contract and keep it to 600 characters', () => {
    expect(notificationBody('CF-001', 'Submitted milestone Foundations.')).toBe(
      'CF-001 · Submitted milestone Foundations.',
    );
    const long = notificationBody('CF-001', 'x'.repeat(700));
    expect(long).toHaveLength(600);
    expect(long.endsWith('…')).toBe(true);
  });
});
