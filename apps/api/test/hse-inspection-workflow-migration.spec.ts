import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { registeredMigrations } from '../src/common/database/registered-migrations';
import { HseInspectionWorkflow1794700000000 } from '../src/common/database/migrations/1794700000000-hse-inspection-workflow';
import {
  assertDisposablePostgresSystemIdentifier,
  assertOwnedDisposableDatabase,
  getDisposablePostgresUrl,
  hasDisposablePostgresTestConfiguration,
} from './helpers/disposable-postgres-safety';

/**
 * Runs HseInspectionWorkflow1794700000000 up and down on a real PostgreSQL
 * database created for this file alone. Opt-in, like the other migration
 * suites. Rows are inserted with `session_replication_role = replica`
 * (no foreign-key triggers; CHECK constraints still apply).
 */
const ownedDatabases = new Set<string>();

async function createDatabase(): Promise<{ name: string; url: string }> {
  const rootUrl = getDisposablePostgresUrl(process.env);
  const name = `cf_plan_test_ins_${randomUUID().replace(/-/g, '')}`;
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
  'HseInspectionWorkflow1794700000000 on PostgreSQL',
  () => {
    let database: { name: string; url: string };
    let dataSource: DataSource;
    const migration = new HseInspectionWorkflow1794700000000();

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
    const notNull = async (table: string, column: string) =>
      (
        (await dataSource.query(
          `SELECT is_nullable FROM information_schema.columns
            WHERE table_name = $1 AND column_name = $2`,
          [table, column],
        )) as Array<{ is_nullable: string }>
      )[0]?.is_nullable === 'NO';
    const inspection = (
      id: string,
      sequence: number,
      status: string,
      extra: { external?: 'full' | 'organisation' } = {},
    ) => {
      const started = ['in_progress', 'completed'].includes(status);
      const completed = status === 'completed';
      const cancelled = status === 'cancelled';
      const external =
        extra.external === 'full'
          ? `'Ngozi', 'Eze', 'SafeWorks'`
          : extra.external === 'organisation'
            ? `NULL, NULL, 'SafeWorks'`
            : 'NULL, NULL, NULL';
      return `
    INSERT INTO "hse_inspection"
      ("id", "contract_id", "contract_site_id", "contract_party_id",
       "inspector_company_user_id", "sequence", "reference_number", "inspection_type",
       "status", "scheduled_date", "started_at", "external_inspector_first_name",
       "external_inspector_last_name", "external_inspector_organization",
       "conducted_at", "overall_result", "summary", "completed_at", "completed_by_id",
       "cancelled_at", "cancelled_by_id", "cancellation_reason")
    VALUES ('${id}', 'CONTRACT', 'SITE', 'PARTY', 'MEMBER', ${sequence}, 'INS-${sequence}',
            'safety', '${status}', '2027-01-10', ${started ? 'now()' : 'NULL'}, ${external},
            ${completed ? `now(), 'pass', 'All good', now(), 'MEMBER'` : 'NULL, NULL, NULL, NULL, NULL'},
            ${cancelled ? `now(), 'MEMBER', 'Rain'` : 'NULL, NULL, NULL'})`;
    };
    const finding = (id: string, inspectionId: string, item: number) => `
    INSERT INTO "hse_inspection_finding"
      ("id", "contract_id", "hse_inspection_id", "item_number", "category",
       "description", "result", "risk_level")
    VALUES ('${id}', 'CONTRACT', '${inspectionId}', ${item}, 'PPE', 'Hats worn',
            'non_compliant', 'high')`;

    beforeAll(async () => {
      database = await createDatabase();
      dataSource = new DataSource({
        type: 'postgres',
        url: database.url,
        migrations: registeredMigrations.slice(
          0,
          registeredMigrations.indexOf(HseInspectionWorkflow1794700000000),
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

    it('refuses while an older inspection exists', async () => {
      await asReplica(`
      INSERT INTO "hse_inspection"
        ("id", "contract_id", "contract_site_id", "inspector_company_user_id",
         "reference_number", "inspection_type", "status", "scheduled_date", "conducted_at",
         "external_inspector_first_name", "external_inspector_last_name",
         "external_inspector_organization", "overall_result", "score_bps", "summary")
      VALUES ('OLD', 'C', 'S', 'M', 'OLD-1', 'safety', 'completed', '2026-01-01', now(),
              '', '', '', 'pass', 0, '')`);
      await expect(
        withRunner((runner) => migration.up(runner)),
      ).rejects.toThrow(/Cannot rework hse_inspection: 1 row/);
      await dataSource.query(`DELETE FROM "hse_inspection" WHERE "id" = 'OLD'`);
    });

    it('leaves the result and the outside inspector empty until they are known', async () => {
      await withRunner((runner) => migration.up(runner));
      expect(await notNull('hse_inspection', 'overall_result')).toBe(false);
      expect(
        await notNull('hse_inspection', 'external_inspector_first_name'),
      ).toBe(false);
      expect(await notNull('hse_inspection', 'contract_party_id')).toBe(true);
      expect(await notNull('hse_inspection_finding', 'recommendation')).toBe(
        false,
      );
      await asReplica(inspection('N1', 1, 'pending'));
      await asReplica(inspection('N2', 2, 'in_progress', { external: 'full' }));
    });

    it('numbers inspections once per contract and items once per inspection', async () => {
      await expect(asReplica(inspection('N3', 1, 'pending'))).rejects.toThrow(
        /uq_hse_inspection_reference|uq_hse_inspection_sequence/,
      );
      await asReplica(finding('F1', 'N2', 1));
      await expect(asReplica(finding('F2', 'N2', 1))).rejects.toThrow(
        /uq_hse_inspection_finding_item/,
      );
    });

    it('records each step with who took it', async () => {
      await expect(
        asReplica(
          `UPDATE "hse_inspection" SET "status" = 'completed' WHERE "id" = 'N2'`,
        ),
      ).rejects.toThrow(/ck_hse_inspection_completed/);
      await expect(
        asReplica(
          `UPDATE "hse_inspection" SET "status" = 'cancelled' WHERE "id" = 'N1'`,
        ),
      ).rejects.toThrow(/ck_hse_inspection_cancelled/);
      await expect(
        asReplica(inspection('N4', 4, 'pending', { external: 'organisation' })),
      ).rejects.toThrow(/ck_hse_inspection_external/);
      await asReplica(inspection('N5', 5, 'completed'));
      await asReplica(inspection('N6', 6, 'cancelled'));
    });

    it('keeps a decided inspection and its findings fixed', async () => {
      await expect(
        dataSource.query(
          `UPDATE "hse_inspection" SET "summary" = 'Edited' WHERE "id" = 'N5'`,
        ),
      ).rejects.toThrow(/completed or cancelled inspection/);
      await expect(
        asReplica(
          `SET LOCAL session_replication_role = origin; ${finding('F3', 'N5', 1)}`,
        ),
      ).rejects.toThrow(/in progress/);
      await expect(
        asReplica(
          `SET LOCAL session_replication_role = origin; ${finding('F4', 'N1', 1)}`,
        ),
      ).rejects.toThrow(/in progress/);
    });

    it('refuses to roll back while inspections exist, then rolls back cleanly', async () => {
      await expect(
        withRunner((runner) => migration.down(runner)),
      ).rejects.toThrow(/Cannot remove the HSE inspection workflow/);
      await asReplica(
        `DELETE FROM "hse_inspection_finding"; DELETE FROM "hse_inspection"`,
      );
      await withRunner((runner) => migration.down(runner));
      expect(await notNull('hse_inspection', 'overall_result')).toBe(true);
      await withRunner((runner) => migration.up(runner));
    });
  },
);
