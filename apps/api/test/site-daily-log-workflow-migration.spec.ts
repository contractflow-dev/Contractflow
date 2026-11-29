import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { registeredMigrations } from '../src/common/database/registered-migrations';
import { SiteDailyLogWorkflow1794300000000 } from '../src/common/database/migrations/1794300000000-site-daily-log-workflow';
import {
  assertDisposablePostgresSystemIdentifier,
  assertOwnedDisposableDatabase,
  getDisposablePostgresUrl,
  hasDisposablePostgresTestConfiguration,
} from './helpers/disposable-postgres-safety';

/**
 * Runs SiteDailyLogWorkflow1794300000000 up and down on a real PostgreSQL
 * database created for this file alone. Opt-in, like the other migration
 * suites. Rows are inserted with `session_replication_role = replica`
 * (no foreign-key triggers; CHECK constraints still apply).
 */
const ownedDatabases = new Set<string>();

async function createDatabase(): Promise<{ name: string; url: string }> {
  const rootUrl = getDisposablePostgresUrl(process.env);
  const name = `cf_plan_test_daily_log_${randomUUID().replace(/-/g, '')}`;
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
  'SiteDailyLogWorkflow1794300000000 on PostgreSQL',
  () => {
    let database: { name: string; url: string };
    let dataSource: DataSource;
    const migration = new SiteDailyLogWorkflow1794300000000();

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
    const log = (
      id: string,
      status: string,
      extra: { version?: number; supersedes?: string; reason?: string } = {},
    ) => `
    INSERT INTO "site_daily_log"
      ("id", "contract_id", "contract_site_id", "contract_party_id", "log_date",
       "weather_condition", "weather_delay_minutes", "work_performed", "status",
       "created_by_id", "version", "supersedes_log_id", "correction_reason",
       "submitted_at", "submitted_by_id")
    VALUES ('${id}', 'CONTRACT', 'SITE', 'PARTY', '2027-01-08', 'clear', 0, 'Work', '${status}',
            'MEMBER', ${extra.version ?? 1}, ${extra.supersedes ? `'${extra.supersedes}'` : 'NULL'},
            ${extra.reason ? `'${extra.reason}'` : 'NULL'},
            ${status === 'draft' ? 'NULL, NULL' : `now(), 'MEMBER'`})`;

    beforeAll(async () => {
      database = await createDatabase();
      dataSource = new DataSource({
        type: 'postgres',
        url: database.url,
        migrations: registeredMigrations.slice(
          0,
          registeredMigrations.indexOf(SiteDailyLogWorkflow1794300000000),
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

    it('refuses while an older log exists', async () => {
      await asReplica(`
      INSERT INTO "site_daily_log"
        ("id", "contract_id", "contract_site_id", "contract_party_id", "log_date",
         "weather_condition", "temperature_celsius", "weather_delay_minutes",
         "work_performed", "work_planned_next", "issues_and_delays", "status",
         "submitted_at", "submitted_by_id", "approved_at", "approved_by_id", "rejection_reason")
      VALUES ('OLD', 'C', 'S', 'P', '2026-01-01', 'clear', 30, 0, 'w', 'n', 'i',
              'on_schedule', now(), 'M', now(), 'M', '')`);
      await expect(
        withRunner((runner) => migration.up(runner)),
      ).rejects.toThrow(/Cannot rework site_daily_log: 1 row/);
      expect(await labels('site_daily_log_status_enum')).toContain(
        'on_schedule',
      );
      await dataSource.query(`DELETE FROM "site_daily_log" WHERE "id" = 'OLD'`);
    });

    it('rebuilds the status, keeping the type name for the recovery planner', async () => {
      await withRunner((runner) => migration.up(runner));
      expect(await labels('site_daily_log_status_enum')).toEqual([
        'draft',
        'submitted',
        'superseded',
      ]);
    });

    it('keeps one first version per site and day', async () => {
      await asReplica(log('L1', 'submitted'));
      await expect(asReplica(log('L2', 'draft'))).rejects.toThrow(
        /uq_site_daily_log_day/,
      );
    });

    it('ties a correction to its version and reason', async () => {
      await expect(
        asReplica(log('C1', 'draft', { version: 2, supersedes: 'L1' })),
      ).rejects.toThrow(/ck_site_daily_log_correction/);
      await asReplica(
        log('C1', 'draft', { version: 2, supersedes: 'L1', reason: 'Fix' }),
      );
      await expect(
        asReplica(
          log('C2', 'draft', { version: 2, supersedes: 'L1', reason: 'Again' }),
        ),
      ).rejects.toThrow(/uq_site_daily_log_open_correction/);
    });

    it('lets a submitted log become superseded, and nothing else', async () => {
      await expect(
        dataSource.query(
          `UPDATE "site_daily_log" SET "work_performed" = 'Edited' WHERE "id" = 'L1'`,
        ),
      ).rejects.toThrow(/can't change; correct it with a new version/);
      await dataSource.query(
        `UPDATE "site_daily_log" SET "status" = 'superseded' WHERE "id" = 'L1'`,
      );
      await expect(
        dataSource.query(
          `UPDATE "site_daily_log" SET "status" = 'submitted' WHERE "id" = 'L1'`,
        ),
      ).rejects.toThrow(/can't change/);
    });

    it('keeps a submitted log’s lines as they are', async () => {
      await expect(
        asReplica(`
        SET LOCAL session_replication_role = origin;
        INSERT INTO "site_daily_log_labour" ("id", "contract_id", "site_daily_log_id", "trade", "worker_count", "minutes_worked")
        VALUES ('LB1', 'CONTRACT', 'L1', 'Welders', 2, 60)`),
      ).rejects.toThrow(/lines of a submitted daily log/);
      // A draft's lines can change (foreign keys skipped for the fixture ids).
      await asReplica(`
      INSERT INTO "site_daily_log_labour" ("id", "contract_id", "site_daily_log_id", "trade", "worker_count", "minutes_worked")
      VALUES ('LB2', 'CONTRACT', 'C1', 'Welders', 2, 60)`);
    });

    it('stores visitor times as times of day', async () => {
      const [{ type }] = (await dataSource.query(
        `SELECT data_type AS type FROM information_schema.columns
        WHERE table_name = 'site_daily_log_visitor' AND column_name = 'time_in'`,
      )) as Array<{ type: string }>;
      expect(type).toBe('time without time zone');
    });

    it('refuses to roll back while logs exist, then rolls back cleanly', async () => {
      await expect(
        withRunner((runner) => migration.down(runner)),
      ).rejects.toThrow(/Cannot remove the daily log workflow/);
      await asReplica(
        `DELETE FROM "site_daily_log_labour"; DELETE FROM "site_daily_log"`,
      );
      await withRunner((runner) => migration.down(runner));
      expect(await labels('site_daily_log_status_enum')).toContain(
        'on_schedule',
      );
      await withRunner((runner) => migration.up(runner));
    });
  },
);
