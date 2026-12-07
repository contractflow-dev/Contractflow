import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { registeredMigrations } from '../src/common/database/registered-migrations';
import { SubcontractsToGroups1795000000000 } from '../src/common/database/migrations/1795000000000-subcontracts-to-groups';
import {
  assertDisposablePostgresSystemIdentifier,
  assertOwnedDisposableDatabase,
  getDisposablePostgresUrl,
  hasDisposablePostgresTestConfiguration,
} from './helpers/disposable-postgres-safety';

/**
 * Runs SubcontractsToGroups1795000000000 up and down on a real PostgreSQL database
 * created for this file alone. Opt-in, like the other migration suites: it
 * needs the disposable PostgreSQL environment variables.
 */
const ownedDatabases = new Set<string>();

async function createDatabase(): Promise<{ name: string; url: string }> {
  const rootUrl = getDisposablePostgresUrl(process.env);
  const name = `cf_plan_test_subgroups_${randomUUID().replace(/-/g, '')}`;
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
  'SubcontractsToGroups1795000000000 on PostgreSQL',
  () => {
    let database: { name: string; url: string };
    let dataSource: DataSource;
    const migration = new SubcontractsToGroups1795000000000();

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
    const insertGroup = (id: string, companyId: string, name: string) =>
      dataSource.query(
        `INSERT INTO "contract_group" ("id", "company_id", "name", "created_by_id")
         VALUES ($1, $2::text, $3, $2::text || 'M')`,
        [id, companyId, name],
      );
    const insertMember = (
      id: string,
      companyId: string,
      groupId: string,
      contractId: string,
    ) =>
      dataSource.query(
        `INSERT INTO "contract_group_member"
           ("id", "company_id", "group_id", "contract_id", "added_by_id")
         VALUES ($1, $2::text, $3, $4, $2::text || 'M')`,
        [id, companyId, groupId, contractId],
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

    beforeAll(async () => {
      database = await createDatabase();
      dataSource = new DataSource({
        type: 'postgres',
        url: database.url,
        // Everything before this migration; the tests apply it by hand.
        migrations: registeredMigrations.slice(
          0,
          registeredMigrations.indexOf(SubcontractsToGroups1795000000000),
        ),
        synchronize: false,
        migrationsRun: false,
        logging: false,
      });
      await dataSource.initialize();
      await dataSource.runMigrations();
      await insertCompany('CLIENT');
      await insertCompany('BUILDER');
      await insertCompany('SUBCO');
      await insertContract('MAIN');
      await insertParty('MAIN', 'CLIENT', 'awarding');
      await insertParty('MAIN', 'BUILDER', 'awarded');
      await insertContract('SUB1', 'MAIN');
      await insertParty('SUB1', 'BUILDER', 'awarding');
      await insertParty('SUB1', 'SUBCO', 'awarded');
      await insertContract('SUB2', 'MAIN');
      await insertParty('SUB2', 'BUILDER', 'awarding');
      await dataSource.query(
        `UPDATE "contract" SET "deleted_at" = now() WHERE "id" = 'SUB2'`,
      );
      await insertContract('LONE');
      await insertParty('LONE', 'BUILDER', 'awarding');
    }, 120_000);

    afterAll(async () => {
      if (dataSource?.isInitialized) await dataSource.destroy();
      if (database) await dropDatabase(database.name);
    });

    it('refuses while a subcontract lacks the main contractor, changing nothing', async () => {
      await insertContract('ORPHAN', 'MAIN');
      await expect(
        withRunner((runner) => migration.up(runner)),
      ).rejects.toThrow(
        /subcontracts without the main contractor as a party: 1/,
      );
      expect(await groups()).toEqual([]);
      expect(await exists('trigger', 'contract_party_rules')).toBe(true);
      await dataSource.query(`DELETE FROM "contract" WHERE "id" = 'ORPHAN'`);
    });

    it('refuses while one of the contracts is already in a group of the main contractor', async () => {
      await insertGroup('EARLY', 'BUILDER', 'Early group');
      await insertMember('EARLYM', 'BUILDER', 'EARLY', 'SUB1');
      await expect(
        withRunner((runner) => migration.up(runner)),
      ).rejects.toThrow(
        /contracts already in a group of their main contractor: 1/,
      );
      await dataSource.query(
        `DELETE FROM "contract_group" WHERE "id" = 'EARLY'`,
      );
    });

    it('refuses while the main contractor already uses the group name', async () => {
      await insertGroup('SAME', 'BUILDER', 'main · MAIN works');
      await expect(
        withRunner((runner) => migration.up(runner)),
      ).rejects.toThrow(/group names already in use: 1/);
      await dataSource.query(
        `DELETE FROM "contract_group" WHERE "id" = 'SAME'`,
      );
    });

    it('groups each main contract with its subcontracts, for the main contractor', async () => {
      // The client's own group is left alone.
      await insertGroup('CLIENTG', 'CLIENT', 'Client group');
      await insertMember('CLIENTM', 'CLIENT', 'CLIENTG', 'MAIN');

      await withRunner((runner) => migration.up(runner));

      const created = (await groups()).filter(({ id }) => id !== 'CLIENTG');
      expect(created).toEqual([
        {
          id: expect.any(String),
          company_id: 'BUILDER',
          name: 'MAIN · MAIN works',
          created_by_id: 'BUILDERM',
        },
      ]);
      // Archived subcontracts too, so the link survives a restore.
      expect(await membersOf(created[0].id)).toEqual(['MAIN', 'SUB1', 'SUB2']);
      expect(await membersOf('CLIENTG')).toEqual(['MAIN']);
      const [{ parent }] = await query<{ parent: string }>(
        `SELECT "parent_contract_id" AS parent FROM "contract" WHERE "id" = 'SUB1'`,
      );
      expect(parent).toBe('MAIN');
    });

    it('lets the main contract’s client join a former subcontract', async () => {
      expect(await exists('trigger', 'contract_party_rules')).toBe(false);
      await insertParty('SUB2', 'CLIENT', 'awarded');
      await dataSource.query(
        `DELETE FROM "contract_party" WHERE "id" = 'SUB2CLIENT'`,
      );
    });

    it('rolls back to the subcontract rules, removing only its groups', async () => {
      await withRunner((runner) => migration.down(runner));

      expect((await groups()).map(({ id }) => id)).toEqual(['CLIENTG']);
      expect(await exists('table', 'contract_group_subcontract_backfill')).toBe(
        false,
      );
      expect(await exists('trigger', 'contract_party_rules')).toBe(true);
      await expect(insertParty('SUB2', 'CLIENT', 'awarded')).rejects.toThrow(
        /main contract's awarding party cannot be a party/,
      );
    });
  },
);
