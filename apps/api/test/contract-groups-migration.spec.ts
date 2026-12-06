import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { registeredMigrations } from '../src/common/database/registered-migrations';
import { ContractGroups1794900000000 } from '../src/common/database/migrations/1794900000000-contract-groups';
import {
  assertDisposablePostgresSystemIdentifier,
  assertOwnedDisposableDatabase,
  getDisposablePostgresUrl,
  hasDisposablePostgresTestConfiguration,
} from './helpers/disposable-postgres-safety';

/**
 * Runs ContractGroups1794900000000 up and down on a real PostgreSQL database
 * created for this file alone. Opt-in, like the other migration suites: it
 * needs the disposable PostgreSQL environment variables.
 */
const ownedDatabases = new Set<string>();

async function createDatabase(): Promise<{ name: string; url: string }> {
  const rootUrl = getDisposablePostgresUrl(process.env);
  const name = `cf_plan_test_groups_${randomUUID().replace(/-/g, '')}`;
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

describeDisposablePostgres('ContractGroups1794900000000 on PostgreSQL', () => {
  let database: { name: string; url: string };
  let dataSource: DataSource;
  const migration = new ContractGroups1794900000000();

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
  const insertContract = (id: string) =>
    dataSource.query(
      `INSERT INTO "contract"
         ("id", "reference_number", "title", "contract_type", "status",
          "original_value_minor", "current_value_minor", "currency_code",
          "retention_rate_bps", "payment_terms_days", "award_date",
          "start_date", "end_date", "defects_liability_days", "timezone")
       VALUES ($1::text, $1::text, $1::text, 'service', 'draft', 100, 100, 'NGN', 0, 30,
               '2026-01-01', '2026-01-02', '2026-12-31', 0, 'UTC')`,
      [id],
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
  const tableCount = async (): Promise<number> => {
    const [{ count }] = (await dataSource.query(
      `SELECT COUNT(*)::int AS count FROM pg_class
        WHERE relname IN ('contract_group', 'contract_group_member')`,
    )) as Array<{ count: number }>;
    return count;
  };

  beforeAll(async () => {
    database = await createDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: database.url,
      // Everything before this migration; the tests apply it by hand.
      migrations: registeredMigrations.slice(
        0,
        registeredMigrations.indexOf(ContractGroups1794900000000),
      ),
      synchronize: false,
      migrationsRun: false,
      logging: false,
    });
    await dataSource.initialize();
    await dataSource.runMigrations();
    await insertCompany('CLIENT');
    await insertCompany('BUILDER');
    await insertCompany('OUTSIDER');
    await insertContract('C1');
    await insertContract('C2');
    await insertParty('C1', 'CLIENT', 'awarding');
    await insertParty('C1', 'BUILDER', 'awarded');
    await insertParty('C2', 'BUILDER', 'awarding');
  }, 120_000);

  afterAll(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
    if (database) await dropDatabase(database.name);
  });

  it('creates the group tables', async () => {
    await withRunner((runner) => migration.up(runner));
    expect(await tableCount()).toBe(2);
  });

  it('keeps group names unique per company, ignoring case', async () => {
    await insertGroup('G1', 'BUILDER', 'Lagos site');
    await expect(insertGroup('G2', 'BUILDER', 'LAGOS SITE')).rejects.toThrow(
      /uq_contract_group_company_name/,
    );
    // Another company may use the same name.
    await insertGroup('G3', 'CLIENT', 'Lagos site');
    await expect(insertGroup('G4', 'BUILDER', '   ')).rejects.toThrow(
      /ck_contract_group_name/,
    );
  });

  it('only lets a party company group a contract', async () => {
    await insertGroup('GO', 'OUTSIDER', 'Not mine');
    await expect(insertMember('MO', 'OUTSIDER', 'GO', 'C1')).rejects.toThrow(
      /only group contracts it is a party to/,
    );
  });

  it('puts a contract in one group per company, independently per company', async () => {
    await insertGroup('G5', 'BUILDER', 'Abuja site');
    await insertMember('M1', 'BUILDER', 'G1', 'C1');
    await expect(insertMember('M2', 'BUILDER', 'G5', 'C1')).rejects.toThrow(
      /uq_contract_group_member_company_contract/,
    );
    // The client groups the same contract its own way.
    await insertMember('M3', 'CLIENT', 'G3', 'C1');
    // Moving it is an update of the one row.
    await dataSource.query(
      `UPDATE "contract_group_member" SET "group_id" = 'G5' WHERE "id" = 'M1'`,
    );
  });

  it("refuses a member row that points at another company's group", async () => {
    await expect(insertMember('MX', 'BUILDER', 'G3', 'C2')).rejects.toThrow(
      /fk_contract_group_member_group/,
    );
  });

  it('ungroups contracts when their group is deleted, leaving the contracts', async () => {
    await dataSource.query(`DELETE FROM "contract_group" WHERE "id" = 'G5'`);
    const members = (await dataSource.query(
      `SELECT "id" FROM "contract_group_member" WHERE "company_id" = 'BUILDER'`,
    )) as unknown[];
    expect(members).toHaveLength(0);
    const contracts = (await dataSource.query(
      `SELECT "id" FROM "contract" WHERE "id" = 'C1'`,
    )) as unknown[];
    expect(contracts).toHaveLength(1);
  });

  it('rolls back completely', async () => {
    await withRunner((runner) => migration.down(runner));
    expect(await tableCount()).toBe(0);
    const [{ functions }] = (await dataSource.query(
      `SELECT COUNT(*)::int AS functions FROM pg_proc
        WHERE proname = 'contract_group_member_rules'`,
    )) as Array<{ functions: number }>;
    expect(functions).toBe(0);
    const [{ indexes }] = (await dataSource.query(
      `SELECT COUNT(*)::int AS indexes FROM pg_class
        WHERE relname = 'ix_invoice_issued_by_party_id'`,
    )) as Array<{ indexes: number }>;
    expect(indexes).toBe(0);
  });
});
