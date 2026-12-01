import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { registeredMigrations } from '../src/common/database/registered-migrations';
import { HseIncidentWorkflow1794600000000 } from '../src/common/database/migrations/1794600000000-hse-incident-workflow';
import {
  assertDisposablePostgresSystemIdentifier,
  assertOwnedDisposableDatabase,
  getDisposablePostgresUrl,
  hasDisposablePostgresTestConfiguration,
} from './helpers/disposable-postgres-safety';

/**
 * Runs HseIncidentWorkflow1794600000000 up and down on a real PostgreSQL
 * database created for this file alone. Opt-in, like the other migration
 * suites. Rows are inserted with `session_replication_role = replica`
 * (no foreign-key triggers; CHECK constraints still apply).
 */
const ownedDatabases = new Set<string>();

async function createDatabase(): Promise<{ name: string; url: string }> {
  const rootUrl = getDisposablePostgresUrl(process.env);
  const name = `cf_plan_test_hse_${randomUUID().replace(/-/g, '')}`;
  const client = new Client({ connectionString: rootUrl });
  await client.connect();
  try {
    const identity = await client.query(
      'SELECT system_identifier::text AS id FROM pg_catalog.pg_control_system()',
    );
    assertDisposablePostgresSystemIdentifier(
      String(identity.rows[0]?.id ?? ''),
      process.env,
    );
    await client.query(`CREATE DATABASE "${name}"`);
    ownedDatabases.add(name);
  } finally {
    await client.end();
  }
  const url = new URL(rootUrl);
  url.pathname = `/${name}`;
  return { name, url: url.toString() };
}

async function dropDatabase(name: string): Promise<void> {
  assertOwnedDisposableDatabase(name, ownedDatabases);
  const client = new Client({
    connectionString: getDisposablePostgresUrl(process.env),
  });
  await client.connect();
  try {
    await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    ownedDatabases.delete(name);
  } finally {
    await client.end();
  }
}

const describeDisposablePostgres = hasDisposablePostgresTestConfiguration(
  process.env,
)
  ? describe
  : describe.skip;

describeDisposablePostgres(
  'HseIncidentWorkflow1794600000000 on PostgreSQL',
  () => {
    let database: { name: string; url: string };
    let dataSource: DataSource;
    const migration = new HseIncidentWorkflow1794600000000();

    const withRunner = async (
      step: (
        runner: ReturnType<DataSource['createQueryRunner']>,
      ) => Promise<void>,
    ) => {
      const runner = dataSource.createQueryRunner();
      await runner.connect();
      await runner.startTransaction();
      try {
        await step(runner);
        await runner.commitTransaction();
      } catch (error) {
        await runner.rollbackTransaction();
        throw error;
      } finally {
        await runner.release();
      }
    };
    const asReplica = (sql: string) =>
      withRunner(async (runner) => {
        await runner.query(`SET LOCAL session_replication_role = replica`);
        await runner.query(sql);
      });
    const labels = async (typeName: string): Promise<string[]> =>
      (
        (await dataSource.query(
          `SELECT enumlabel::text AS label FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
        WHERE t.typname = $1 ORDER BY enumsortorder`,
          [typeName],
        )) as Array<{ label: string }>
      ).map(({ label }) => label);
    const incident = (
      id: string,
      sequence: number,
      status: string,
      extra: { notifiable?: boolean; authority?: boolean } = {},
    ) => {
      const investigated = status !== 'reported';
      const submitted = ['awaiting_closure', 'closed'].includes(status);
      const closed = status === 'closed';
      return `
    INSERT INTO "hse_incident"
      ("id", "contract_id", "contract_site_id", "sequence", "reference_number",
       "incident_type", "severity", "status", "occurred_at", "location_detail",
       "description", "immediate_action_taken", "root_cause", "investigation_summary",
       "lost_time_days", "currency_code", "is_notifiable", "authority_notified_at",
       "authority_name", "reported_at", "reported_by_id", "reported_by_party_id",
       "investigation_started_at", "investigated_by_id", "submitted_for_closure_at",
       "closed_at", "closed_by_id")
    VALUES ('${id}', 'CONTRACT', 'SITE', ${sequence}, 'INC-${sequence}', 'accident', 'minor',
            '${status}', now() - interval '1 hour', 'Steps', 'Slip', 'First aid',
            ${submitted ? `'Cause', 'Summary'` : 'NULL, NULL'}, 0, 'NGN',
            ${extra.notifiable ? 'true' : 'false'},
            ${extra.authority ? `now(), 'Inspectorate'` : 'NULL, NULL'},
            now(), 'MEMBER', 'PARTY',
            ${investigated ? `now(), 'MEMBER'` : 'NULL, NULL'},
            ${submitted ? 'now()' : 'NULL'},
            ${closed ? `now(), 'CLIENT'` : 'NULL, NULL'})`;
    };
    const person = (id: string, incidentId: string, position: number) => `
    INSERT INTO "hse_incident_person"
      ("id", "contract_id", "hse_incident_id", "position", "first_name", "last_name", "involvement")
    VALUES ('${id}', 'CONTRACT', '${incidentId}', ${position}, 'Ada', 'Obi', 'witness')`;
    const action = (id: string, incidentId: string | null, status = 'open') => `
    INSERT INTO "hse_corrective_action"
      ("id", "contract_id", "hse_incident_id", "assigned_to_company_user_id", "description",
       "priority", "status", "due_date", "created_by_id", "verified_at", "verified_by_id",
       "completed_at", "completed_by_id", "completion_note")
    VALUES ('${id}', 'CONTRACT', ${incidentId ? `'${incidentId}'` : 'NULL'}, 'MEMBER', 'Fix it',
            'high', '${status}', '2027-01-31', 'MEMBER',
            ${status === 'verified' ? `now(), 'CLIENT'` : 'NULL, NULL'},
            ${['completed', 'verified'].includes(status) ? `now(), 'MEMBER', 'Done'` : 'NULL, NULL, NULL'})`;

    beforeAll(async () => {
      database = await createDatabase();
      dataSource = new DataSource({
        type: 'postgres',
        url: database.url,
        migrations: registeredMigrations.slice(
          0,
          registeredMigrations.indexOf(HseIncidentWorkflow1794600000000),
        ),
        synchronize: false,
        migrationsRun: false,
        logging: false,
      });
      await dataSource.initialize();
      await dataSource.runMigrations();
    }, 120_000);

    afterAll(async () => {
      if (dataSource?.isInitialized) await dataSource.destroy();
      if (database) await dropDatabase(database.name);
    });

    it('refuses while an older incident exists', async () => {
      await asReplica(`
      INSERT INTO "hse_incident"
        ("id", "contract_id", "contract_site_id", "reference_number", "incident_type",
         "severity", "status", "occurred_at", "location_detail", "description",
         "immediate_action_taken", "root_cause", "investigation_summary", "lost_time_days",
         "estimated_cost_minor", "currency_code", "is_notifiable", "authority_notified_at",
         "reported_at", "reported_by_id", "investigated_by_id", "closed_at", "closed_by_id")
      VALUES ('OLD', 'C', 'S', 'OLD-1', 'accident', 'minor', 'open', now(), '', '', '', '', '',
              0, 0, 'NGN', false, now(), now(), 'M', 'M', now(), 'M')`);
      await expect(
        withRunner((runner) => migration.up(runner)),
      ).rejects.toThrow(/Cannot rework hse_incident: 1 row/);
      expect(await labels('hse_incident_status_enum')).toContain('in_progress');
      await dataSource.query(`DELETE FROM "hse_incident" WHERE "id" = 'OLD'`);
    });

    it('rebuilds both statuses, keeping their type names', async () => {
      await withRunner((runner) => migration.up(runner));
      expect(await labels('hse_incident_status_enum')).toEqual([
        'reported',
        'under_investigation',
        'awaiting_closure',
        'closed',
      ]);
      expect(await labels('hse_corrective_action_status_enum')).toEqual([
        'open',
        'completed',
        'verified',
        'cancelled',
      ]);
    });

    it('takes several people and actions per incident, numbered once per contract', async () => {
      await asReplica(incident('I1', 1, 'under_investigation'));
      await asReplica(person('P1', 'I1', 1));
      await asReplica(person('P2', 'I1', 2));
      await asReplica(action('A1', 'I1'));
      await asReplica(action('A2', 'I1'));
      await expect(asReplica(incident('I2', 1, 'reported'))).rejects.toThrow(
        /uq_hse_incident_reference|uq_hse_incident_sequence/,
      );
    });

    it('records each step with who took it', async () => {
      await expect(
        asReplica(
          `UPDATE "hse_incident" SET "status" = 'closed' WHERE "id" = 'I1'`,
        ),
      ).rejects.toThrow(/ck_hse_incident/);
      await expect(
        asReplica(incident('I3', 3, 'closed', { notifiable: true })),
      ).rejects.toThrow(/ck_hse_incident_authority/);
      await asReplica(
        incident('I3', 3, 'closed', { notifiable: true, authority: true }),
      );
      await expect(asReplica(action('A3', null))).rejects.toThrow(
        /ck_hse_corrective_action_source/,
      );
    });

    it('keeps a closed incident, its people and decided actions fixed', async () => {
      await expect(
        dataSource.query(
          `UPDATE "hse_incident" SET "description" = 'Edited' WHERE "id" = 'I3'`,
        ),
      ).rejects.toThrow(/closed incident/);
      await expect(
        asReplica(
          `SET LOCAL session_replication_role = origin; ${person('P3', 'I3', 1)}`,
        ),
      ).rejects.toThrow(/closed incident/);
      await asReplica(action('A4', 'I1', 'verified'));
      await expect(
        dataSource.query(
          `UPDATE "hse_corrective_action" SET "description" = 'Edited' WHERE "id" = 'A4'`,
        ),
      ).rejects.toThrow(/verified or cancelled/);
    });

    it('refuses to roll back while incidents exist, then rolls back cleanly', async () => {
      await expect(
        withRunner((runner) => migration.down(runner)),
      ).rejects.toThrow(/Cannot remove the HSE incident workflow/);
      await asReplica(
        `DELETE FROM "hse_corrective_action"; DELETE FROM "hse_incident_person"; DELETE FROM "hse_incident"`,
      );
      await withRunner((runner) => migration.down(runner));
      expect(await labels('hse_incident_status_enum')).toContain('in_progress');
      await withRunner((runner) => migration.up(runner));
    });
  },
);
