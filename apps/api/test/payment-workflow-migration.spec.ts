import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { registeredMigrations } from '../src/common/database/registered-migrations';
import { PaymentWorkflow1794500000000 } from '../src/common/database/migrations/1794500000000-payment-workflow';
import {
  assertDisposablePostgresSystemIdentifier,
  assertOwnedDisposableDatabase,
  getDisposablePostgresUrl,
  hasDisposablePostgresTestConfiguration,
} from './helpers/disposable-postgres-safety';

/**
 * Runs PaymentWorkflow1794500000000 up and down on a real PostgreSQL
 * database created for this file alone. Opt-in, like the other migration
 * suites. Rows are inserted with `session_replication_role = replica`
 * (no foreign-key triggers; CHECK constraints still apply).
 */
const ownedDatabases = new Set<string>();

async function createDatabase(): Promise<{ name: string; url: string }> {
  const rootUrl = getDisposablePostgresUrl(process.env);
  const name = `cf_plan_test_payment_${randomUUID().replace(/-/g, '')}`;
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

describeDisposablePostgres('PaymentWorkflow1794500000000 on PostgreSQL', () => {
  let database: { name: string; url: string };
  let dataSource: DataSource;
  const migration = new PaymentWorkflow1794500000000();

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
  const payment = (
    id: string,
    sequence: number,
    status: string,
    extra: { amount?: number; approvedBy?: string; key?: string } = {},
  ) => {
    const approved = ['approved', 'received'].includes(status);
    return `
    INSERT INTO "payment"
      ("id", "contract_id", "invoice_id", "sequence", "payment_reference", "idempotency_key",
       "amount_minor", "currency_code", "invoice_amount_minor", "invoice_currency_code",
       "payment_method", "status", "payment_date", "recorded_at", "recorded_by_id",
       "approved_at", "approved_by_id", "rejected_at", "rejected_by_id", "rejection_reason",
       "cancelled_at", "cancelled_by_id", "receipt_confirmed_at", "receipt_confirmed_by_id")
    VALUES ('${id}', 'CONTRACT', 'INVOICE', ${sequence}, 'PAY-${sequence}', '${extra.key ?? `key-${id}`}',
            ${extra.amount ?? 1000}, 'NGN', ${extra.amount ?? 1000}, 'NGN',
            'bank_transfer', '${status}', '2027-02-01', now(), 'OFFICER',
            ${approved ? `now(), '${extra.approvedBy ?? 'DIRECTOR'}'` : 'NULL, NULL'},
            ${status === 'rejected' ? `now(), 'DIRECTOR', 'Wrong'` : 'NULL, NULL, NULL'},
            ${status === 'cancelled' ? `now(), 'OFFICER'` : 'NULL, NULL'},
            ${status === 'received' ? `now(), 'CONTRACTOR'` : 'NULL, NULL'})`;
  };

  beforeAll(async () => {
    database = await createDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: database.url,
      migrations: registeredMigrations.slice(
        0,
        registeredMigrations.indexOf(PaymentWorkflow1794500000000),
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

  it('refuses while an older payment exists', async () => {
    await asReplica(`
      INSERT INTO "payment"
        ("id", "contract_id", "invoice_id", "payment_reference", "idempotency_key",
         "amount_minor", "currency_code", "invoice_amount_minor", "invoice_currency_code",
         "fx_base_currency_code", "fx_rate_micro", "fx_rate_source", "fx_rate_at",
         "payment_method", "status", "payment_date", "external_reference", "recorded_at",
         "recorded_by_id", "approved_at", "approved_by_id", "receipt_confirmed_at",
         "receipt_confirmed_by_id", "notes")
      VALUES ('OLD', 'C', 'I', 'OLD-1', 'k', 1, 'NGN', 1, 'NGN', 'NGN', 1000000, 'x', now(),
              'cash', 'completed', '2026-01-01', '', now(), 'M', now(), 'M', now(), 'M', '')`);
    await expect(withRunner((runner) => migration.up(runner))).rejects.toThrow(
      /Cannot rework payment: 1 row/,
    );
    expect(await labels('payment_status_enum')).toContain('completed');
    await dataSource.query(`DELETE FROM "payment" WHERE "id" = 'OLD'`);
  });

  it('rebuilds the status, keeping the type name for the recovery planner', async () => {
    await withRunner((runner) => migration.up(runner));
    expect(await labels('payment_status_enum')).toEqual([
      'pending_approval',
      'approved',
      'rejected',
      'cancelled',
      'received',
    ]);
  });

  it('numbers payments and keys retries once per contract', async () => {
    await asReplica(payment('P1', 1, 'pending_approval'));
    await expect(
      asReplica(payment('P2', 1, 'pending_approval')),
    ).rejects.toThrow(/uq_payment_reference|uq_payment_sequence/);
    await expect(
      asReplica(payment('P2', 2, 'pending_approval', { key: 'key-P1' })),
    ).rejects.toThrow(/uq_payment_idempotency_key/);
    await expect(
      asReplica(payment('P2', 2, 'pending_approval', { amount: 0 })),
    ).rejects.toThrow(/ck_payment_amount/);
  });

  it('needs two people, and each step with who took it', async () => {
    await expect(
      asReplica(payment('P3', 3, 'approved', { approvedBy: 'OFFICER' })),
    ).rejects.toThrow(/ck_payment_two_people/);
    await expect(
      asReplica(`UPDATE "payment" SET "status" = 'rejected' WHERE "id" = 'P1'`),
    ).rejects.toThrow(/ck_payment_rejected/);
  });

  it('allows only the next step, which sets only its own columns', async () => {
    await expect(
      dataSource.query(
        `UPDATE "payment" SET "amount_minor" = 5, "invoice_amount_minor" = 5 WHERE "id" = 'P1'`,
      ),
    ).rejects.toThrow(/next step/);
    // Pending straight to received skips approval.
    await expect(
      dataSource.query(
        `UPDATE "payment" SET "status" = 'received', "receipt_confirmed_at" = now(), "receipt_confirmed_by_id" = 'X' WHERE "id" = 'P1'`,
      ),
    ).rejects.toThrow(/next step/);
    // Cancelling touches only its columns (foreign keys skipped for fixture ids).
    await asReplica(`
      SET LOCAL session_replication_role = origin;
      ALTER TABLE "payment" DISABLE TRIGGER ALL;
      ALTER TABLE "payment" ENABLE TRIGGER "payment_steps";
      UPDATE "payment" SET "status" = 'cancelled', "cancelled_at" = now(), "cancelled_by_id" = 'OFFICER' WHERE "id" = 'P1';
      ALTER TABLE "payment" ENABLE TRIGGER ALL`);
    await expect(
      dataSource.query(
        `UPDATE "payment" SET "status" = 'pending_approval', "cancelled_at" = NULL, "cancelled_by_id" = NULL WHERE "id" = 'P1'`,
      ),
    ).rejects.toThrow(/next step/);
  });

  it('refuses to roll back while payments exist, then rolls back cleanly', async () => {
    await expect(
      withRunner((runner) => migration.down(runner)),
    ).rejects.toThrow(/Cannot remove the payment workflow/);
    await asReplica(`DELETE FROM "payment"`);
    await withRunner((runner) => migration.down(runner));
    expect(await labels('payment_status_enum')).toContain('completed');
    await withRunner((runner) => migration.up(runner));
  });
});
