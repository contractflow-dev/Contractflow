import { describe, expect, it } from 'vitest';
import {
  EHseActionStatus,
  EHseInspectionResult,
  EHseInspectionRiskLevel,
  EHseInspectionStatus,
} from '@contractflow/contracts-schema';
import {
  assertCompletable,
  assertConductedAt,
  assertEditable,
  assertRecording,
  externalInspector,
  inspectionReference,
  needsAction,
} from './inspection.rules';

const finding = (
  id: string,
  result: EHseInspectionResult,
  riskLevel: EHseInspectionRiskLevel,
  itemNumber = 1,
) => ({ id, itemNumber, result, riskLevel });

describe('inspection rules', () => {
  it('numbers inspections INS-001 onwards', () => {
    expect(inspectionReference(1)).toBe('INS-001');
    expect(inspectionReference(1234)).toBe('INS-1234');
  });

  it('changes details until completed or cancelled, findings only in progress', () => {
    expect(() => assertEditable(EHseInspectionStatus.PENDING)).not.toThrow();
    expect(() =>
      assertEditable(EHseInspectionStatus.IN_PROGRESS),
    ).not.toThrow();
    expect(() => assertEditable(EHseInspectionStatus.COMPLETED)).toThrow(
      /completed inspection can’t change/,
    );
    expect(() => assertRecording(EHseInspectionStatus.PENDING)).toThrow(
      /Start the inspection first/,
    );
    expect(() =>
      assertRecording(EHseInspectionStatus.IN_PROGRESS),
    ).not.toThrow();
    expect(() => assertRecording(EHseInspectionStatus.CANCELLED)).toThrow(
      /cancelled inspection/,
    );
  });

  it('names an outside inspector in full, with any organisation', () => {
    expect(
      externalInspector({
        externalInspectorFirstName: ' Ngozi ',
        externalInspectorLastName: 'Eze',
        externalInspectorOrganization: '',
      }),
    ).toEqual({
      externalInspectorFirstName: 'Ngozi',
      externalInspectorLastName: 'Eze',
      externalInspectorOrganization: null,
    });
    expect(() =>
      externalInspector({
        externalInspectorFirstName: 'Ngozi',
        externalInspectorLastName: null,
        externalInspectorOrganization: null,
      }),
    ).toThrow(/first and last name/);
    expect(() =>
      externalInspector({
        externalInspectorFirstName: null,
        externalInspectorLastName: null,
        externalInspectorOrganization: 'Labour Inspectorate',
      }),
    ).toThrow(/Name the outside inspector/);
  });

  it('needs a corrective action for high-risk non-compliant findings', () => {
    expect(
      needsAction(
        finding(
          'f',
          EHseInspectionResult.NON_COMPLIANT,
          EHseInspectionRiskLevel.HIGH,
        ),
      ),
    ).toBe(true);
    expect(
      needsAction(
        finding(
          'f',
          EHseInspectionResult.NON_COMPLIANT,
          EHseInspectionRiskLevel.MEDIUM,
        ),
      ),
    ).toBe(false);
  });

  it('completes with findings, each high-risk failure answered', () => {
    const inProgress = EHseInspectionStatus.IN_PROGRESS;
    expect(() => assertCompletable(inProgress, [], [])).toThrow(
      /at least one finding/,
    );
    const findings = [
      finding(
        'f1',
        EHseInspectionResult.COMPLIANT,
        EHseInspectionRiskLevel.LOW,
        1,
      ),
      finding(
        'f2',
        EHseInspectionResult.NON_COMPLIANT,
        EHseInspectionRiskLevel.HIGH,
        2,
      ),
    ];
    expect(() => assertCompletable(inProgress, findings, [])).toThrow(/item 2/);
    expect(() =>
      assertCompletable(inProgress, findings, [
        { hseInspectionFindingId: 'f2', status: EHseActionStatus.CANCELLED },
      ]),
    ).toThrow(/item 2/);
    expect(() =>
      assertCompletable(inProgress, findings, [
        { hseInspectionFindingId: 'f2', status: EHseActionStatus.OPEN },
      ]),
    ).not.toThrow();
  });

  it('takes place at a real time, not in the future', () => {
    const now = new Date('2027-01-10T12:00:00Z');
    expect(() =>
      assertConductedAt(new Date('2027-01-10T09:00:00Z'), now),
    ).not.toThrow();
    expect(() =>
      assertConductedAt(new Date('2027-01-11T09:00:00Z'), now),
    ).toThrow(/future/);
    expect(() => assertConductedAt(new Date('nope'), now)).toThrow(
      /took place/,
    );
  });
});
