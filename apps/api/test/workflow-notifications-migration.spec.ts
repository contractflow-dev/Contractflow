import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { registeredMigrations } from '../src/common/database/registered-migrations';
import { WorkflowNotifications1795300000000 } from '../src/common/database/migrations/1795300000000-workflow-notifications';
import {
  assertDisposablePostgresSystemIdentifier,
  assertOwnedDisposableDatabase,
  getDisposablePostgresUrl,
  hasDisposablePostgresTestConfiguration,
} from './helpers/disposable-postgres-safety';
import {
  captureDatabaseSnapshot,
  type DatabaseSnapshot,
} from './helpers/schema-snapshot';

/**
 * Runs WorkflowNotifications1795300000000 up and down on a real PostgreSQL
 * database created for this file alone. Opt-in, like the other migration
 * suites: it needs the disposable PostgreSQL environment variables.
 */
const ownedDatabases = new Set<string>();

async function createDatabase(): Promise<{ name: string; url: string }> {
  const rootUrl = getDisposablePostgresUrl(process.env);
  const name = `cf_plan_test_notify_${randomUUID().replace(/-/g, '')}`;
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

// ULIDs: the old table checks `entity_id`, and every id column is 26 wide.
const ID = {
  company: '01JCOMPANY0000000000000000',
  user: '01JUSER000000000000000000A',
  member: '01JMEMBER0000000000000000A',
  contract: '01JCONTRACT00000000000000A',
  activity: '01JACTIVITY00000000000000A',
  entity: '01JENT1TY0000000000000000A',
};

describeDisposablePostgres(
  'WorkflowNotifications1795300000000 on PostgreSQL',
  () => {
    let database: { name: string; url: string };
    let dataSource: DataSource;
    let before: DatabaseSnapshot;
    const migration = new WorkflowNotifications1795300000000();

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
    const snapshot = async () => {
      const client = new Client({ connectionString: database.url });
      await client.connect();
      try {
        const { migrationHistory: _history, ...schema } =
          await captureDatabaseSnapshot(client);
        return schema;
      } finally {
        await client.end();
      }
    };
    const query = <T>(sql: string, params: unknown[] = []) =>
      dataSource.query(sql, params) as Promise<T[]>;
    const tableExists = async (name: string) =>
      (
        await query<{ present: boolean }>(
          `SELECT to_regclass($1) IS NOT NULL AS present`,
          [name],
        )
      )[0].present;

    const insertOldNotification = () =>
      dataSource.query(
        `INSERT INTO "notification"
           ("id", "recipient_user_id", "contract_id", "notification_type",
            "title", "body", "entity_type", "entity_id", "channel",
            "sent_at", "read_at")
         VALUES ('01JOLDNOTIFICATION0000000A', $1, $2, 'x', 'x', 'x', 'x', $3,
                 'email', now(), now())`,
        [ID.user, ID.contract, ID.entity],
      );
    const insertNotification = (recipient: string) =>
      dataSource.query(
        `INSERT INTO "notification"
           ("id", "company_id", "recipient_company_user_id", "contract_id",
            "contract_reference", "source_activity_id", "action", "title",
            "body", "needs_action")
         VALUES (substr(md5(random()::text), 1, 26), $1, $2, $3, 'CF-001', $4,
                 'milestone.submitted', 'Title', 'Body', true)`,
        [ID.company, recipient, ID.contract, ID.activity],
      );

    beforeAll(async () => {
      database = await createDatabase();
      dataSource = new DataSource({
        type: 'postgres',
        url: database.url,
        // Everything before this migration; the tests apply it by hand.
        migrations: registeredMigrations.slice(
          0,
          registeredMigrations.indexOf(WorkflowNotifications1795300000000),
        ),
        synchronize: false,
        migrationsRun: false,
        logging: false,
      });
      await dataSource.initialize();
      await dataSource.runMigrations();

      await dataSource.query(
        `INSERT INTO "company"
           ("id", "name", "legal_name", "registration_number",
            "tax_identification_number", "email", "phone_number", "website",
            "address_line1", "address_line2", "city", "state_region",
            "postal_code", "country_code", "default_currency_code", "status")
         VALUES ($1, 'C', 'C', 'R', 'T', 'c@example.test', '', '', '', '', '',
                 '', '', 'NG', 'NGN', 'active')`,
        [ID.company],
      );
      await dataSource.query(
        `INSERT INTO "app_user"
           ("id", "email", "first_name", "last_name", "middle_name",
            "phone_number", "password_hash", "is_platform_admin", "mfa_enabled",
            "timezone")
         VALUES ($1, 'u@example.test', 'A', 'B', '', '', 'x', false, false, 'UTC')`,
        [ID.user],
      );
      await dataSource.query(
        `INSERT INTO "company_user"
           ("id", "company_id", "user_id", "company_role", "job_title",
            "status", "joined_at")
         VALUES ($1, $2, $3, 'Member', '', 'active', now())`,
        [ID.member, ID.company, ID.user],
      );
      await dataSource.query(
        `INSERT INTO "contract"
           ("id", "reference_number", "title", "contract_type", "status",
            "original_value_minor", "current_value_minor", "currency_code",
            "retention_rate_bps", "payment_terms_days", "award_date",
            "start_date", "end_date", "defects_liability_days", "timezone")
         VALUES ($1, 'CF-001', 'Jetty', 'service', 'draft', 100, 100, 'NGN',
                 0, 30, '2026-01-01', '2026-01-02', '2026-12-31', 0, 'UTC')`,
        [ID.contract],
      );
      await dataSource.query(
        `INSERT INTO "activity_log"
           ("id", "contract_id", "company_id", "actor_user_id", "action",
            "entity_type", "entity_id", "summary", "changes", "metadata",
            "occurred_at")
         VALUES ($1, $2, $3, $4, 'milestone.submitted', 'milestone', $5,
                 'Submitted.', '{}', '{}', now())`,
        [ID.activity, ID.contract, ID.company, ID.member, ID.entity],
      );
      before = await snapshot();
    }, 120_000);

    afterAll(async () => {
      if (dataSource?.isInitialized) await dataSource.destroy();
      if (database) await dropDatabase(database.name);
    });

    it('refuses while the old table holds a row, changing nothing', async () => {
      await insertOldNotification();
      await expect(
        withRunner((runner) => migration.up(runner)),
      ).rejects.toThrow(/notification table: it holds 1 row/);
      expect(await tableExists('notification_processed')).toBe(false);
      await dataSource.query(`DELETE FROM "notification"`);
    });

    it('creates the notification, processed and worker-state tables', async () => {
      await withRunner((runner) => migration.up(runner));

      expect(await tableExists('notification_processed')).toBe(true);
      const state = await query<{ id: number; recent: boolean }>(
        `SELECT "id", "started_at" > now() - interval '1 minute' AS recent
           FROM "notification_worker_state"`,
      );
      expect(state).toEqual([{ id: 1, recent: true }]);
      await expect(
        dataSource.query(
          `INSERT INTO "notification_worker_state" ("id") VALUES (2)`,
        ),
      ).rejects.toThrow(/ck_notification_worker_state_one/);
    });

    it('makes one notification per activity entry and recipient', async () => {
      await insertNotification(ID.member);
      await expect(insertNotification(ID.member)).rejects.toThrow(
        /uq_notification_activity_recipient/,
      );
    });

    it('keeps a recipient inside their own company', async () => {
      const other = '01JOTHERCOMPANY00000000000';
      await dataSource.query(`DELETE FROM "notification"`);
      await dataSource.query(
        `INSERT INTO "company"
           ("id", "name", "legal_name", "registration_number",
            "tax_identification_number", "email", "phone_number", "website",
            "address_line1", "address_line2", "city", "state_region",
            "postal_code", "country_code", "default_currency_code", "status")
         VALUES ($1, 'O', 'O', 'R2', 'T2', 'o@example.test', '', '', '', '', '',
                 '', '', 'NG', 'NGN', 'active')`,
        [other],
      );
      await expect(
        dataSource.query(
          `INSERT INTO "notification"
             ("id", "company_id", "recipient_company_user_id", "contract_id",
              "contract_reference", "source_activity_id", "action", "title",
              "body", "needs_action")
           VALUES ('01JCROSSCOMPANY00000000000', $1, $2, $3, 'CF-001', $4,
                   'milestone.submitted', 'Title', 'Body', true)`,
          [other, ID.member, ID.contract, ID.activity],
        ),
      ).rejects.toThrow(/fk_notification_recipient/);
      await dataSource.query(`DELETE FROM "company" WHERE "id" = $1`, [other]);
    });

    it('rolls back to the old table exactly', async () => {
      await dataSource.query(`DELETE FROM "notification"`);
      await withRunner((runner) => migration.down(runner));
      expect(await snapshot()).toEqual(before);
    });
  },
);
