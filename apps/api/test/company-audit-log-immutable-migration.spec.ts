import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { registeredMigrations } from '../src/common/database/registered-migrations';
import { CompanyAuditLogImmutable1795200000000 } from '../src/common/database/migrations/1795200000000-company-audit-log-immutable';
import {
  assertDisposablePostgresSystemIdentifier,
  assertOwnedDisposableDatabase,
  getDisposablePostgresUrl,
  hasDisposablePostgresTestConfiguration,
} from './helpers/disposable-postgres-safety';

/**
 * Runs CompanyAuditLogImmutable1795200000000 up and down on a real PostgreSQL database
 * created for this file alone. Opt-in, like the other migration suites: it
 * needs the disposable PostgreSQL environment variables.
 */
const ownedDatabases = new Set<string>();

async function createDatabase(): Promise<{ name: string; url: string }> {
  const rootUrl = getDisposablePostgresUrl(process.env);
  const name = `cf_plan_test_auditlog_${randomUUID().replace(/-/g, '')}`;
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
  'CompanyAuditLogImmutable1795200000000 on PostgreSQL',
  () => {
    let database: { name: string; url: string };
    let dataSource: DataSource;
    const migration = new CompanyAuditLogImmutable1795200000000();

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
    const insertEntry = (id: string, companyId: string) =>
      dataSource.query(
        `INSERT INTO "company_audit_log"
         ("id", "company_id", "actor_company_user_id", "actor_user_id",
          "action", "entity_type", "summary", "occurred_at")
       VALUES ($1, $2::text, $2::text || 'M', $2::text || 'U',
               'contract_group.created', 'contract_group', 'Created', now())`,
        [id, companyId],
      );
    const entry = async (id: string) =>
      (
        (await dataSource.query(
          `SELECT "summary", "actor_company_user_id" AS actor
           FROM "company_audit_log" WHERE "id" = $1`,
          [id],
        )) as Array<{ summary: string; actor: string | null }>
      )[0];

    beforeAll(async () => {
      database = await createDatabase();
      dataSource = new DataSource({
        type: 'postgres',
        url: database.url,
        // Everything before this migration; the tests apply it by hand.
        migrations: registeredMigrations.slice(
          0,
          registeredMigrations.indexOf(CompanyAuditLogImmutable1795200000000),
        ),
        synchronize: false,
        migrationsRun: false,
        logging: false,
      });
      await dataSource.initialize();
      await dataSource.runMigrations();
      await insertCompany('KEEP');
      await insertCompany('GONE');
      await insertEntry('E1', 'KEEP');
      await insertEntry('E2', 'GONE');
      await withRunner((runner) => migration.up(runner));
    }, 120_000);

    afterAll(async () => {
      if (dataSource?.isInitialized) await dataSource.destroy();
      if (database) await dropDatabase(database.name);
    });

    it('refuses a direct change or deletion', async () => {
      await expect(
        dataSource.query(
          `UPDATE "company_audit_log" SET "summary" = 'Edited' WHERE "id" = 'E1'`,
        ),
      ).rejects.toThrow(/audit trail can't be changed/);
      await expect(
        dataSource.query(
          `UPDATE "company_audit_log" SET "actor_company_user_id" = NULL,
                  "summary" = 'Edited' WHERE "id" = 'E1'`,
        ),
      ).rejects.toThrow(/audit trail can't be changed/);
      await expect(
        dataSource.query(`DELETE FROM "company_audit_log" WHERE "id" = 'E1'`),
      ).rejects.toThrow(/audit trail can't be changed/);
      expect(await entry('E1')).toEqual({ summary: 'Created', actor: 'KEEPM' });
    });

    it('lets its foreign keys clear a deleted actor and remove a deleted company', async () => {
      await dataSource.query(`DELETE FROM "company_user" WHERE "id" = 'KEEPM'`);
      expect(await entry('E1')).toEqual({ summary: 'Created', actor: null });

      await dataSource.query(`DELETE FROM "company" WHERE "id" = 'GONE'`);
      expect(await entry('E2')).toBeUndefined();
    });

    it('rolls back to the repository-only rule', async () => {
      await withRunner((runner) => migration.down(runner));
      await dataSource.query(
        `UPDATE "company_audit_log" SET "summary" = 'Edited' WHERE "id" = 'E1'`,
      );
      expect((await entry('E1')).summary).toBe('Edited');
    });
  },
);
