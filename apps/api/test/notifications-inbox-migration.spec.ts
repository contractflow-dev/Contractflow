import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { registeredMigrations } from '../src/common/database/registered-migrations';
import { NotificationsInbox1795100000000 } from '../src/common/database/migrations/1795100000000-notifications-inbox';
import {
  assertDisposablePostgresSystemIdentifier,
  assertOwnedDisposableDatabase,
  getDisposablePostgresUrl,
  hasDisposablePostgresTestConfiguration,
} from './helpers/disposable-postgres-safety';

/**
 * Runs NotificationsInbox1795100000000 up and down on a real PostgreSQL database
 * created for this file alone. Opt-in, like the other migration suites: it
 * needs the disposable PostgreSQL environment variables.
 */
const ownedDatabases = new Set<string>();

async function createDatabase(): Promise<{ name: string; url: string }> {
  const rootUrl = getDisposablePostgresUrl(process.env);
  const name = `cf_plan_test_notifications_${randomUUID().replace(/-/g, '')}`;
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
  'NotificationsInbox1795100000000 on PostgreSQL',
  () => {
    let database: { name: string; url: string };
    let dataSource: DataSource;
    const migration = new NotificationsInbox1795100000000();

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

    // ULIDs, as the entity_id CHECK requires.
    const CONTRACT = '01J0000000000000000000C001';
    const ENTRY_1 = '01J00000000000000000000E01';
    const ENTRY_2 = '01J00000000000000000000E02';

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
    const insertEntry = (id: string) =>
      dataSource.query(
        `INSERT INTO "activity_log"
         ("id", "contract_id", "company_id", "actor_user_id", "action",
          "entity_type", "entity_id", "summary", "changes", "metadata",
          "occurred_at")
       VALUES ($1, $2, 'BUILDER', 'BUILDERM', 'milestone.submitted',
               'milestone', $2, 'Submitted.', '{}', '{}', now())`,
        [id, CONTRACT],
      );
    const insertNotification = (
      id: string,
      entry: string,
      recipient: string,
      extra: { workspace?: string | null; title?: string } = {},
    ) =>
      dataSource.query(
        `INSERT INTO "notification"
         ("id", "recipient_user_id", "company_id", "contract_id",
          "activity_log_id", "action", "workspace", "title", "body",
          "entity_type", "entity_id")
       VALUES ($1, $3::text || 'U', $3, $4, $2, 'milestone.submitted', $5,
               $6, 'Submitted.', 'milestone', $4)`,
        [
          id,
          entry,
          recipient,
          CONTRACT,
          extra.workspace === undefined ? 'project' : extra.workspace,
          extra.title ?? 'CTR-1: A milestone is waiting for your approval',
        ],
      );
    const count = async (sql: string) => {
      const [{ n }] = (await dataSource.query(sql)) as Array<{ n: number }>;
      return Number(n);
    };

    beforeAll(async () => {
      database = await createDatabase();
      dataSource = new DataSource({
        type: 'postgres',
        url: database.url,
        // Everything before this migration; the tests apply it by hand.
        migrations: registeredMigrations.slice(
          0,
          registeredMigrations.indexOf(NotificationsInbox1795100000000),
        ),
        synchronize: false,
        migrationsRun: false,
        logging: false,
      });
      await dataSource.initialize();
      await dataSource.runMigrations();
      await insertCompany('CLIENT');
      await insertCompany('BUILDER');
      await dataSource.query(
        `INSERT INTO "contract"
         ("id", "reference_number", "title", "contract_type", "status",
          "original_value_minor", "current_value_minor", "currency_code",
          "retention_rate_bps", "payment_terms_days", "award_date",
          "start_date", "end_date", "defects_liability_days", "timezone")
       VALUES ($1, 'CTR-1', 'Road', 'service', 'active', 100, 100, 'NGN', 0, 30,
               '2026-01-01', '2026-01-02', '2026-12-31', 0, 'UTC')`,
        [CONTRACT],
      );
      await insertEntry(ENTRY_1);
    }, 120_000);

    afterAll(async () => {
      if (dataSource?.isInitialized) await dataSource.destroy();
      if (database) await dropDatabase(database.name);
    });

    it('refuses while the old table holds rows, changing nothing', async () => {
      await dataSource.query(
        `INSERT INTO "notification"
         ("id", "recipient_user_id", "contract_id", "notification_type",
          "title", "body", "entity_type", "entity_id", "channel", "sent_at",
          "read_at")
       VALUES ('01J00000000000000000000D01', 'CLIENTU', $1, 'x', 'x', 'x',
               'milestone', $1, 'email', now(), now())`,
        [CONTRACT],
      );
      await expect(
        withRunner((runner) => migration.up(runner)),
      ).rejects.toThrow(/"notification" holds 1 row/);
      expect(
        await count(
          `SELECT COUNT(*)::int AS n FROM information_schema.tables
          WHERE table_name = 'notification_dispatch_state'`,
        ),
      ).toBe(0);
      await dataSource.query('DELETE FROM "notification"');
    });

    it('starts the cursor at the newest activity entry', async () => {
      await withRunner((runner) => migration.up(runner));
      const rows = (await dataSource.query(
        'SELECT "id", "last_activity_log_id" FROM "notification_dispatch_state"',
      )) as Array<{ id: number; last_activity_log_id: string | null }>;
      expect(rows).toEqual([{ id: 1, last_activity_log_id: ENTRY_1 }]);
      await expect(
        dataSource.query(
          `INSERT INTO "notification_dispatch_state" ("id") VALUES (2)`,
        ),
      ).rejects.toThrow(/ck_notification_dispatch_state_single/);
    });

    it('stores one unread notification per person and entry', async () => {
      await insertNotification('01JN0000000000000000000001', ENTRY_1, 'CLIENT');
      const [row] = (await dataSource.query(
        `SELECT "read_at", "company_id" FROM "notification"
        WHERE "id" = '01JN0000000000000000000001'`,
      )) as Array<{ read_at: Date | null; company_id: string }>;
      expect(row).toEqual({ read_at: null, company_id: 'CLIENT' });

      await expect(
        insertNotification('01JN0000000000000000000002', ENTRY_1, 'CLIENT'),
      ).rejects.toThrow(/uq_notification_activity_log_recipient/);
      // Another person, or another entry, is a new notification.
      await insertNotification(
        '01JN0000000000000000000003',
        ENTRY_1,
        'BUILDER',
      );
      await insertEntry(ENTRY_2);
      await insertNotification(
        '01JN0000000000000000000004',
        ENTRY_2,
        'CLIENT',
        {
          workspace: null,
        },
      );
    });

    it('checks the workspace and the title', async () => {
      await insertEntry('01J00000000000000000000E03');
      await expect(
        insertNotification(
          '01JN0000000000000000000005',
          '01J00000000000000000000E03',
          'CLIENT',
          { workspace: 'payroll' },
        ),
      ).rejects.toThrow(/ck_notification_workspace/);
      await expect(
        insertNotification(
          '01JN0000000000000000000006',
          '01J00000000000000000000E03',
          'CLIENT',
          { title: '  ' },
        ),
      ).rejects.toThrow(/ck_notification_title/);
    });

    it("deletes a company's notifications with the company", async () => {
      await dataSource.query(`DELETE FROM "company" WHERE "id" = 'CLIENT'`);
      expect(
        await count(
          `SELECT COUNT(*)::int AS n FROM "notification" WHERE "company_id" = 'CLIENT'`,
        ),
      ).toBe(0);
      // The builder's own notification stays.
      expect(await count('SELECT COUNT(*)::int AS n FROM "notification"')).toBe(
        1,
      );
    });

    it('refuses to roll back while notifications exist, then rolls back completely', async () => {
      await expect(
        withRunner((runner) => migration.down(runner)),
      ).rejects.toThrow(/"notification" holds 1 row/);

      await dataSource.query('DELETE FROM "notification"');
      await withRunner((runner) => migration.down(runner));
      expect(
        await count(
          `SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_name = 'notification'
            AND column_name IN ('company_id', 'activity_log_id', 'action', 'workspace')`,
        ),
      ).toBe(0);
      expect(
        await count(
          `SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_name = 'notification'
            AND column_name IN ('notification_type', 'channel', 'status', 'sent_at')`,
        ),
      ).toBe(4);
      expect(
        await count(
          `SELECT COUNT(*)::int AS n FROM information_schema.tables
          WHERE table_name = 'notification_dispatch_state'`,
        ),
      ).toBe(0);
      // And forward again.
      await withRunner((runner) => migration.up(runner));
    });
  },
);
