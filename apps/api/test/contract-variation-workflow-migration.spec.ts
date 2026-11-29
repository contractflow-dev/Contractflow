import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { registeredMigrations } from '../src/common/database/registered-migrations';
import { ContractVariationWorkflow1794200000000 } from '../src/common/database/migrations/1794200000000-contract-variation-workflow';
import {
  assertDisposablePostgresSystemIdentifier,
  assertOwnedDisposableDatabase,
  getDisposablePostgresUrl,
  hasDisposablePostgresTestConfiguration,
} from './helpers/disposable-postgres-safety';

/**
 * Runs ContractVariationWorkflow1794200000000 up and down on a real
 * PostgreSQL database created for this file alone. Opt-in, like the other
 * migration suites. Rows are inserted with `session_replication_role =
 * replica`, which skips foreign-key triggers (not CHECK constraints), so the
 * tests don't need whole companies and members.
 */
const ownedDatabases = new Set<string>();

async function createDatabase(): Promise<{ name: string; url: string }> {
  const rootUrl = getDisposablePostgresUrl(process.env);
  const name = `cf_plan_test_variation_${randomUUID().replace(/-/g, '')}`;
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
  'ContractVariationWorkflow1794200000000 on PostgreSQL',
  () => {
    let database: { name: string; url: string };
    let dataSource: DataSource;
    const migration = new ContractVariationWorkflow1794200000000();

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
    /** Runs SQL without foreign-key triggers, in one transaction. */
    const asReplica = (sql: string) =>
      withRunner(async (runner) => {
        await runner.query(`SET LOCAL session_replication_role = replica`);
        await runner.query(sql);
      });
    const labels = async (typeName: string): Promise<string[]> => {
      const rows = (await dataSource.query(
        `SELECT enumlabel::text AS label FROM pg_enum e
           JOIN pg_type t ON t.oid = e.enumtypid
          WHERE t.typname = $1 ORDER BY enumsortorder`,
        [typeName],
      )) as Array<{ label: string }>;
      return rows.map(({ label }) => label);
    };
    const tableExists = async (name: string) =>
      Number(
        (
          (await dataSource.query(
            `SELECT COUNT(*)::int AS n FROM information_schema.tables
              WHERE table_schema = current_schema() AND table_name = $1`,
            [name],
          )) as Array<{ n: number }>
        )[0].n,
      ) === 1;

    const NEW_ROW = (id: string, status: string, extra = '') => `
      INSERT INTO "contract_variation"
        ("id", "contract_id", "raised_by_party_id", "sequence", "reference_number",
         "title", "description", "justification", "category", "status",
         "amount_delta_minor", "currency_code", "time_adjustment_days",
         "original_value_minor", "original_end_date", "created_by_id",
         "submitted_at", "submitted_by_id", "decided_at", "decided_by_id", "decision_reason"${extra ? '' : ''})
      VALUES ('${id}', 'CONTRACT', 'PARTY', ${id === 'V1' ? 1 : 2}, 'VAR-00${id === 'V1' ? 1 : 2}',
              'Drainage', 'Add drainage', 'Standing water', 'cost', '${status}',
              500, 'NGN', 0, 10000, '2027-11-30', 'MEMBER',
              now(), 'MEMBER',
              ${status === 'approved' ? `now(), 'MEMBER', 'Agreed'` : 'NULL, NULL, NULL'})`;

    beforeAll(async () => {
      database = await createDatabase();
      dataSource = new DataSource({
        type: 'postgres',
        url: database.url,
        migrations: registeredMigrations.slice(
          0,
          registeredMigrations.indexOf(ContractVariationWorkflow1794200000000),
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

    it('refuses while an older variation row exists, changing nothing', async () => {
      await asReplica(`
        INSERT INTO "contract_variation"
          ("id", "contract_id", "raised_by_party_id", "reference_number", "title",
           "description", "variation_type", "status", "amount_delta_minor",
           "currency_code", "time_extension_days", "submitted_at",
           "submitted_by_id", "decided_at", "decided_by_id", "decision_note")
        VALUES ('OLD', 'CONTRACT', 'PARTY', 'VO-1', 'Old', 'Old', 'scope_change',
                'negotiating', 0, 'NGN', 0, now(), 'MEMBER', now(), 'MEMBER', '')`);
      await expect(
        withRunner((runner) => migration.up(runner)),
      ).rejects.toThrow(/Cannot rework contract_variation: 1 row/);
      expect(await labels('contract_variation_status_enum')).toContain(
        'negotiating',
      );
      expect(await tableExists('contract_variation_history')).toBe(false);
      await dataSource.query(
        `DELETE FROM "contract_variation" WHERE "id" = 'OLD'`,
      );
    });

    it('adds the workflow statuses, category and record tables', async () => {
      await withRunner((runner) => migration.up(runner));
      expect(await labels('contract_variation_status_enum')).toEqual([
        'draft',
        'submitted',
        'under_review',
        'more_information_required',
        'resubmitted',
        'pending_second_approval',
        'approved',
        'rejected',
        'withdrawn',
      ]);
      expect(await labels('contract_variation_category_enum')).toEqual([
        'scope',
        'cost',
        'time',
        'combined',
      ]);
      for (const table of [
        'contract_variation_impact',
        'contract_variation_evidence',
        'contract_variation_approval',
        'contract_variation_history',
      ]) {
        expect(await tableExists(table)).toBe(true);
      }
      // The recovery planner's domain probe still finds both original types.
      expect(await labels('contract_variation_variation_type_enum')).toContain(
        'scope_change',
      );
    });

    it('ties the category to the amount and days', async () => {
      await expect(
        asReplica(NEW_ROW('V1', 'draft').replace("'cost'", "'scope'")),
      ).rejects.toThrow(/ck_contract_variation_category/);
    });

    it('requires a reason and decider once a variation is final', async () => {
      await expect(
        asReplica(NEW_ROW('V1', 'draft').replace("'draft'", "'rejected'")),
      ).rejects.toThrow(/ck_contract_variation_decided/);
    });

    it('refuses any change to an approved variation (D-06)', async () => {
      await asReplica(NEW_ROW('V1', 'approved'));
      await expect(
        dataSource.query(
          `UPDATE "contract_variation" SET "title" = 'Changed' WHERE "id" = 'V1'`,
        ),
      ).rejects.toThrow(
        /approved, rejected or withdrawn variation can't change/,
      );
    });

    it('lets an open variation change', async () => {
      await asReplica(NEW_ROW('V2', 'submitted'));
      await dataSource.query(
        `UPDATE "contract_variation" SET "status" = 'under_review' WHERE "id" = 'V2'`,
      );
      const [row] = (await dataSource.query(
        `SELECT "status"::text AS status FROM "contract_variation" WHERE "id" = 'V2'`,
      )) as Array<{ status: string }>;
      expect(row.status).toBe('under_review');
    });

    it('keeps references unique per contract', async () => {
      await expect(
        asReplica(NEW_ROW('V1', 'submitted').replace("'V1'", "'V3'")),
      ).rejects.toThrow(/uq_contract_variation_(reference|sequence)/);
    });

    it('refuses changes to decisions and history', async () => {
      await asReplica(`
        INSERT INTO "contract_variation_approval"
          ("id", "contract_id", "variation_id", "step", "decision",
           "decided_by_id", "decided_by_company_id", "reason", "decided_at")
        VALUES ('A1', 'CONTRACT', 'V1', 'initial', 'approved', 'MEMBER', 'COMPANY', 'Agreed', now())`);
      await asReplica(`
        INSERT INTO "contract_variation_history"
          ("id", "contract_id", "variation_id", "action", "actor_company_user_id",
           "actor_company_id", "actor_role", "occurred_at")
        VALUES ('H1', 'CONTRACT', 'V1', 'approved', 'MEMBER', 'COMPANY', 'Client Project Manager', now())`);
      await expect(
        dataSource.query(
          `UPDATE "contract_variation_approval" SET "reason" = 'x' WHERE "id" = 'A1'`,
        ),
      ).rejects.toThrow(/can't be changed/);
      await expect(
        dataSource.query(
          `UPDATE "contract_variation_history" SET "reason" = 'x' WHERE "id" = 'H1'`,
        ),
      ).rejects.toThrow(/can't be changed/);
      await expect(
        asReplica(`
          INSERT INTO "contract_variation_approval"
            ("id", "contract_id", "variation_id", "step", "decision",
             "decided_by_id", "decided_by_company_id", "reason", "decided_at")
          VALUES ('A2', 'CONTRACT', 'V1', 'initial', 'approved', 'MEMBER', 'COMPANY', 'Again', now())`),
      ).rejects.toThrow(/uq_contract_variation_approval_step/);
    });

    it('refuses to roll back while variations exist', async () => {
      await expect(
        withRunner((runner) => migration.down(runner)),
      ).rejects.toThrow(/Cannot remove the variation workflow: 2 variation/);
    });

    it('rolls back to the original shape once they are removed', async () => {
      await asReplica(`
        DELETE FROM "contract_variation_history";
        DELETE FROM "contract_variation_approval";
        DELETE FROM "contract_variation"`);
      await withRunner((runner) => migration.down(runner));
      expect(await labels('contract_variation_status_enum')).toEqual([
        'draft',
        'submitted',
        'under_review',
        'pending_approval',
        'approved',
        'rejected',
        'negotiating',
        'implemented',
        'cancelled',
        'withdrawn',
      ]);
      expect(await tableExists('contract_variation_history')).toBe(false);
      const columns = (await dataSource.query(
        `SELECT column_name FROM information_schema.columns
          WHERE table_schema = current_schema() AND table_name = 'contract_variation'
          ORDER BY column_name`,
      )) as Array<{ column_name: string }>;
      expect(columns.map(({ column_name }) => column_name)).toEqual(
        expect.arrayContaining([
          'time_extension_days',
          'decision_note',
          'variation_type',
        ]),
      );
      expect(columns.map(({ column_name }) => column_name)).not.toContain(
        'category',
      );
      // And forward again, cleanly.
      await withRunner((runner) => migration.up(runner));
    });
  },
);
