import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  CONTRACT_ACTIVITY_ACTIONS,
  MILESTONE_ACTIVITY_ACTIONS,
  MILESTONE_DECISION_ACTIONS,
  INCIDENT_ACTIVITY_ACTIONS,
  INSPECTION_ACTIVITY_ACTIONS,
  INVOICE_ACTIVITY_ACTIONS,
  PAYMENT_ACTIVITY_ACTIONS,
  SITE_LOG_ACTIVITY_ACTIONS,
  STAGE_ACTIVITY_ACTIONS,
  VARIATION_ACTIVITY_ACTIONS,
} from '@contractflow/contracts-schema';
import { describe, expect, it } from 'vitest';

/** Every non-test service file under `src/modules`. */
function serviceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return serviceFiles(path);
    return /[\\/]services[\\/][^\\/]+\.ts$/.test(path) &&
      !path.endsWith('.spec.ts')
      ? [path]
      : [];
  });
}

describe('CONTRACT_ACTIVITY_ACTIONS', () => {
  it('lists exactly the actions the services write to the activity log', () => {
    const written = new Set<string>();
    for (const file of serviceFiles(join(__dirname, '..', '..'))) {
      for (const match of readFileSync(file, 'utf8').matchAll(
        /'((?:contract|document|stage|milestone|variation|site_log|invoice|payment|incident|inspection|corrective_action)\.[a-z_]+)'/g,
      )) {
        written.add(match[1]);
      }
    }

    // A new action must be added to the shared list (the action filter
    // accepts only listed values), and a listed action must still be
    // written, unless older entries still use it.
    const noLongerWritten = ['contract.subcontract_created'];
    expect([...written, ...noLongerWritten].sort()).toEqual(
      [...CONTRACT_ACTIVITY_ACTIONS].sort(),
    );
  });

  it('groups every Project workspace action as a stage or a milestone action', () => {
    const project = CONTRACT_ACTIVITY_ACTIONS.filter((action) =>
      /^(stage|milestone)\./.test(action),
    );
    expect(
      [...STAGE_ACTIVITY_ACTIONS, ...MILESTONE_ACTIVITY_ACTIONS].sort(),
    ).toEqual([...project].sort());
    expect(STAGE_ACTIVITY_ACTIONS.every((a) => a.startsWith('stage.'))).toBe(
      true,
    );
    expect(
      MILESTONE_ACTIVITY_ACTIONS.every((a) => a.startsWith('milestone.')),
    ).toBe(true);
    for (const action of MILESTONE_DECISION_ACTIONS) {
      expect(MILESTONE_ACTIVITY_ACTIONS).toContain(action);
    }
  });

  it('groups every variation action', () => {
    expect([...VARIATION_ACTIVITY_ACTIONS].sort()).toEqual(
      CONTRACT_ACTIVITY_ACTIONS.filter((a) =>
        a.startsWith('variation.'),
      ).sort(),
    );
  });

  it('groups every daily log action', () => {
    expect([...SITE_LOG_ACTIVITY_ACTIONS].sort()).toEqual(
      CONTRACT_ACTIVITY_ACTIONS.filter((a) => a.startsWith('site_log.')).sort(),
    );
  });

  it('groups every invoice action', () => {
    expect([...INVOICE_ACTIVITY_ACTIONS].sort()).toEqual(
      CONTRACT_ACTIVITY_ACTIONS.filter((a) => a.startsWith('invoice.')).sort(),
    );
  });

  it('groups every incident and corrective action action', () => {
    expect([...INCIDENT_ACTIVITY_ACTIONS].sort()).toEqual(
      CONTRACT_ACTIVITY_ACTIONS.filter(
        (a) => a.startsWith('incident.') || a.startsWith('corrective_action.'),
      ).sort(),
    );
  });

  it('groups every inspection action', () => {
    expect([...INSPECTION_ACTIVITY_ACTIONS].sort()).toEqual(
      CONTRACT_ACTIVITY_ACTIONS.filter((a) =>
        a.startsWith('inspection.'),
      ).sort(),
    );
  });

  it('groups every payment action', () => {
    expect([...PAYMENT_ACTIVITY_ACTIONS].sort()).toEqual(
      CONTRACT_ACTIVITY_ACTIONS.filter((a) => a.startsWith('payment.')).sort(),
    );
  });

  it('names every action area.verb_noun', () => {
    for (const action of CONTRACT_ACTIVITY_ACTIONS) {
      expect(action).toMatch(/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/);
    }
  });
});
