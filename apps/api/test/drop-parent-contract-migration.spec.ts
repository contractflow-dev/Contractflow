import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { registeredMigrations } from '../src/common/database/registered-migrations';
import { DropParentContract1795300000000 } from '../src/common/database/migrations/1795300000000-drop-parent-contract';
import { SubcontractsToGroups1795000000000 } from '../src/common/database/migrations/1795000000000-subcontracts-to-groups';
import {
  assertDisposablePostgresSystemIdentifier,
  assertOwnedDisposableDatabase,
  getDisposablePostgresUrl,
  hasDisposablePostgresTestConfiguration,
} from './helpers/disposable-postgres-safety';

/**
 * Runs DropParentContract1795300000000 up and down on a real PostgreSQL database
 * created for this file alone. Opt-in, like the other migration suites: it
 * needs the disposable PostgreSQL environment variables.
 */
const ownedDatabases = new Set<string>();

async function createDatabase(): Promise<{ name: string; url: string }> {
  const rootUrl = getDisposablePostgresUrl(process.env);
  const name = `cf_plan_test_dropparent_${randomUUID().replace(/-/g, '')}`;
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
  'DropParentContract1795300000000 on PostgreSQL',
  () => {
    let database: { name: string; url: string };
    let dataSource: DataSource;
    const migration = new DropParentContract1795300000000();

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

    const insertCompany = async (id: string) => {
      await dataSource.query(
        `INSERT INTO "company"
           ("id", "name", "legal_name", "registration_number",
            "tax_identification_number", "email", "phone_number", "website",
            "address_line1", "address_line2", "city", "state_region",
            "postal_code", "country_code", "default_currency_code", "status")
         VALUES ($1::text, $1::text, $1::text, $1::text, $1::text, $1::text || '@example.test', '', '', '', '', '',
                 '', '', 'NG', 'NGN', 'active')`,
        [id],
      );
      await dataSource.query(
        `INSERT INTO "app_user"
           ("id", "email", "first_name", "last_name", "middle_name",
            "phone_number", "password_hash", "is_platform_admin", "mfa_enabled",
            "timezone")
         VALUES ($1::text || 'U', $1::text || 'u@example.test', 'A', 'B', '', '', 'x',
                 false, false, 'UTC')`,
        [id],
      );
      await dataSource.query(
        `INSERT INTO "company_user"
           ("id", "company_id", "user_id", "company_role", "job_title",
            "status", "joined_at")
         VALUES ($1::text || 'M', $1::text, $1::text || 'U', 'Company Administrator', '',
                 'active', now())`,
        [id],
      );
    };
    const insertContract = (id: string, parent: string | null = null) =>
      dataSource.query(
        `INSERT INTO "contract"
           ("id", "reference_number", "title", "contract_type", "status",
            "parent_contract_id", "original_value_minor", "current_value_minor",
            "currency_code", "retention_rate_bps", "payment_terms_days",
            "award_date", "start_date", "end_date", "defects_liability_days",
            "timezone")
         VALUES ($1::text, $1::text, $1::text || ' works', 'service', 'draft',
                 $2::text, 100, 100, 'NGN', 0, 30, '2026-01-01', '2026-01-02',
                 '2026-12-31', 0, 'UTC')`,
        [id, parent],
      );
    const insertParty = (contractId: string, companyId: string, type: string) =>
      dataSource.query(
        `INSERT INTO "contract_party" ("id", "contract_id", "company_id", "party_type")
         VALUES ($1::text || $2::text, $1::text, $2::text, $3::contract_party_party_type_enum)`,
        [contractId, companyId, type],
      );

    const query = <T>(sql: string, params: unknown[] = []) =>
      dataSource.query(sql, params) as Promise<T[]>;
    const groups = () =>
      query<{
        id: string;
        company_id: string;
        name: string;
        created_by_id: string;
      }>(
        `SELECT "id", "company_id", "name", "created_by_id" FROM "contract_group"
          ORDER BY "name"`,
      );
    const membersOf = async (groupId: string) =>
      (
        await query<{ contract_id: string }>(
          `SELECT "contract_id" FROM "contract_group_member"
            WHERE "group_id" = $1 ORDER BY "contract_id"`,
          [groupId],
        )
      ).map(({ contract_id }) => contract_id);
    const exists = async (kind: 'table' | 'trigger', name: string) => {
      const [{ n }] = await query<{ n: number }>(
        kind === 'table'
          ? `SELECT COUNT(*)::int AS n FROM pg_class WHERE relname = $1`
          : `SELECT COUNT(*)::int AS n FROM pg_trigger WHERE tgname = $1`,
        [name],
      );
      return n > 0;
    };

    const hasColumn = async () => {
      const [{ n }] = await query<{ n: number }>(
        `SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_name = 'contract' AND column_name = 'parent_contract_id'`,
      );
      return n > 0;
    };

    beforeAll(async () => {
      database = await createDatabase();
      dataSource = new DataSource({
        type: 'postgres',
        url: database.url,
        // Everything before this migration; the tests apply it by hand.
        migrations: registeredMigrations.slice(
          0,
          registeredMigrations.indexOf(DropParentContract1795300000000),
        ),
        synchronize: false,
        migrationsRun: false,
        logging: false,
      });
      await dataSource.initialize();
      // Seed subcontracts as they were before stage 2 ran.
      await dataSource.runMigrations();
      await withRunner((runner) =>
        new SubcontractsToGroups1795000000000().down(runner),
      );
      await insertCompany('CLIENT');
      await insertCompany('BUILDER');
      await insertContract('MAIN');
      await insertParty('MAIN', 'CLIENT', 'awarding');
      await insertParty('MAIN', 'BUILDER', 'awarded');
      await insertContract('SUB1', 'MAIN');
      await insertParty('SUB1', 'BUILDER', 'awarding');
      await withRunner((runner) =>
        new SubcontractsToGroups1795000000000().up(runner),
      );
    }, 120_000);

    afterAll(async () => {
      if (dataSource?.isInitialized) await dataSource.destroy();
      if (database) await dropDatabase(database.name);
    });

    it('drops the parent column and its rules, keeping the groups', async () => {
      const [group] = await groups();
      await withRunner((runner) => migration.up(runner));

      expect(await hasColumn()).toBe(false);
      expect(await exists('trigger', 'contract_parent_rules')).toBe(false);
      expect(await exists('table', 'contract_group_subcontract_backfill')).toBe(
        false,
      );
      expect(await membersOf(group.id)).toEqual(['MAIN', 'SUB1']);
      // New contracts no longer have, or need, a parent.
      await dataSource.query(
        `INSERT INTO "contract"
           ("id", "reference_number", "title", "contract_type", "status",
            "original_value_minor", "current_value_minor", "currency_code",
            "retention_rate_bps", "payment_terms_days", "award_date",
            "start_date", "end_date", "defects_liability_days", "timezone")
         VALUES ('LATER', 'LATER', 'Later works', 'service', 'draft', 100,
                 100, 'NGN', 0, 30, '2026-01-01', '2026-01-02', '2026-12-31',
                 0, 'UTC')`,
      );
    });

    it('rolls back the structure, so the earlier migrations can be reverted', async () => {
      await withRunner((runner) => migration.down(runner));

      expect(await hasColumn()).toBe(true);
      expect(await exists('trigger', 'contract_parent_rules')).toBe(true);
      const parents = await query<{ id: string; parent: string | null }>(
        `SELECT "id", "parent_contract_id" AS parent FROM "contract"
          WHERE "id" IN ('SUB1', 'LATER') ORDER BY "id"`,
      );
      // The old links are not restored: the groups carry them.
      expect(parents).toEqual([
        { id: 'LATER', parent: null },
        { id: 'SUB1', parent: null },
      ]);
      await expect(
        dataSource.query(
          `UPDATE "contract" SET "parent_contract_id" = 'SUB1' WHERE "id" = 'SUB1'`,
        ),
      ).rejects.toThrow(/ck_contract_not_own_parent|cannot be changed/);

      // Stage 2 can be reverted next, and keeps the group it no longer lists.
      const before = (await groups()).length;
      await withRunner((runner) =>
        new SubcontractsToGroups1795000000000().down(runner),
      );
      expect((await groups()).length).toBe(before);
      expect(await exists('trigger', 'contract_party_rules')).toBe(true);
    });
  },
);
