import { describe, expect, it } from 'vitest';
import {
  EHseActionStatus,
  EHseIncidentStatus,
} from '@contractflow/contracts-schema';
import {
  assertClosable,
  assertInvestigable,
  assertOccurredAt,
  assertSubmittable,
  incidentReference,
  isActionOverdue,
  requireText,
} from './incident.rules';

const incident = (overrides: Record<string, unknown> = {}) => ({
  status: EHseIncidentStatus.UNDER_INVESTIGATION,
  rootCause: 'Wet ground, no signage.',
  investigationSummary: 'Signage added; housekeeping briefing.',
  isNotifiable: false,
  authorityNotifiedAt: null as Date | null,
  ...overrides,
});
const action = (status: EHseActionStatus) => ({ status });

describe('incident rules', () => {
  it('numbers incidents on the contract', () => {
    expect(incidentReference(7)).toBe('INC-007');
  });

  it('refuses incidents in the future or without a time', () => {
    const now = new Date('2027-01-10T12:00:00Z');
    expect(() =>
      assertOccurredAt(new Date('2027-01-10T11:00:00Z'), now),
    ).not.toThrow();
    expect(() =>
      assertOccurredAt(new Date('2027-01-10T13:00:00Z'), now),
    ).toThrow(/future/);
    expect(() => assertOccurredAt(new Date('nonsense'), now)).toThrow(
      /date and time/,
    );
  });

  it('lets the contractor work only before submission', () => {
    expect(() =>
      assertInvestigable(EHseIncidentStatus.UNDER_INVESTIGATION),
    ).not.toThrow();
    expect(() =>
      assertInvestigable(EHseIncidentStatus.AWAITING_CLOSURE),
    ).toThrow(/waiting for the client/);
    expect(() => assertInvestigable(EHseIncidentStatus.CLOSED)).toThrow(
      /closed/,
    );
  });

  it('submits once the cause and summary are recorded and no action is open', () => {
    expect(() =>
      assertSubmittable(incident(), [action(EHseActionStatus.COMPLETED)]),
    ).not.toThrow();
    expect(() => assertSubmittable(incident({ rootCause: ' ' }), [])).toThrow(
      /root cause/,
    );
    expect(() =>
      assertSubmittable(incident(), [action(EHseActionStatus.OPEN)]),
    ).toThrow(/Complete or cancel/);
    expect(() =>
      assertSubmittable(incident({ status: EHseIncidentStatus.REPORTED }), []),
    ).toThrow(/under investigation/);
  });

  it('closes once every action is verified or cancelled and the authority knows', () => {
    const waiting = incident({ status: EHseIncidentStatus.AWAITING_CLOSURE });
    expect(() =>
      assertClosable(waiting, [
        action(EHseActionStatus.VERIFIED),
        action(EHseActionStatus.CANCELLED),
      ]),
    ).not.toThrow();
    expect(() =>
      assertClosable(waiting, [action(EHseActionStatus.COMPLETED)]),
    ).toThrow(/Verify every/);
    expect(() =>
      assertClosable({ ...waiting, isNotifiable: true }, []),
    ).toThrow(/notifiable/);
    expect(() =>
      assertClosable(
        { ...waiting, isNotifiable: true, authorityNotifiedAt: new Date() },
        [],
      ),
    ).not.toThrow();
  });

  it('marks open actions past their due date as overdue', () => {
    expect(
      isActionOverdue(
        { status: EHseActionStatus.OPEN, dueDate: '2027-01-09' },
        '2027-01-10',
      ),
    ).toBe(true);
    expect(
      isActionOverdue(
        { status: EHseActionStatus.OPEN, dueDate: '2027-01-10' },
        '2027-01-10',
      ),
    ).toBe(false);
    expect(
      isActionOverdue(
        { status: EHseActionStatus.COMPLETED, dueDate: '2027-01-01' },
        '2027-01-10',
      ),
    ).toBe(false);
  });

  it('requires reasons', () => {
    expect(requireText(' Done ', 'a note')).toBe('Done');
    expect(() => requireText('', 'a reason for returning it')).toThrow(
      'Give a reason for returning it.',
    );
  });
});
