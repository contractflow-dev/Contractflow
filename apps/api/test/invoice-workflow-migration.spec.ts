import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { registeredMigrations } from '../src/common/database/registered-migrations';
import { InvoiceWorkflow1794400000000 } from '../src/common/database/migrations/1794400000000-invoice-workflow';
import {
  assertDisposablePostgresSystemIdentifier,
  assertOwnedDisposableDatabase,
  getDisposablePostgresUrl,
  hasDisposablePostgresTestConfiguration,
} from './helpers/disposable-postgres-safety';

/**
 * Runs InvoiceWorkflow1794400000000 up and down on a real PostgreSQL
 * database created for this file alone. Opt-in, like the other migration
 * suites. Rows are inserted with `session_replication_role = replica`
 * (no foreign-key triggers; CHECK constraints still apply).
 */
const ownedDatabases = new Set<string>();

async function createDatabase(): Promise<{ name: string; url: string }> {
  const rootUrl = getDisposablePostgresUrl(process.env);
  const name = `cf_plan_test_invoice_${randomUUID().replace(/-/g, '')}`;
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

describeDisposablePostgres('InvoiceWorkflow1794400000000 on PostgreSQL', () => {
  let database: { name: string; url: string };
  let dataSource: DataSource;
  const migration = new InvoiceWorkflow1794400000000();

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
  const invoice = (
    id: string,
    sequence: number,
    status: string,
    extra: { resubmits?: string; net?: number } = {},
  ) => {
    const submitted = status !== 'draft';
    const certified = ['certified', 'partially_paid', 'paid'].includes(status);
    const rejected = status === 'rejected';
    return `
    INSERT INTO "invoice"
      ("id", "contract_id", "issued_by_party_id", "billed_to_party_id", "sequence",
       "invoice_number", "invoice_type", "status", "issue_date", "due_date",
       "period_start", "period_end", "currency_code", "gross_amount_minor",
       "adjustments_total_minor", "net_payable_minor", "amount_paid_minor",
       "created_by_id", "submitted_at", "submitted_by_id", "certified_at", "certified_by_id",
       "rejected_at", "rejected_by_id", "rejection_reason", "resubmits_invoice_id")
    VALUES ('${id}', 'CONTRACT', 'ISSUER', 'BILLED', ${sequence}, 'INV-${sequence}', 'interim',
            '${status}', ${submitted ? `'2027-02-01', '2027-03-03'` : 'NULL, NULL'},
            '2027-01-01', '2027-01-31', 'NGN', 1000, -100, ${extra.net ?? 900}, 0, 'MEMBER',
            ${submitted ? `now(), 'MEMBER'` : 'NULL, NULL'},
            ${certified ? `now(), 'CLIENT'` : 'NULL, NULL'},
            ${rejected ? `now(), 'CLIENT', 'Wrong'` : 'NULL, NULL, NULL'},
            ${extra.resubmits ? `'${extra.resubmits}'` : 'NULL'})`;
  };
  const line = (id: string, invoiceId: string, milestoneId = 'M1') => `
    INSERT INTO "invoice_line_item"
      ("id", "contract_id", "invoice_id", "milestone_id", "line_number", "description",
       "quantity_milli", "unit_of_measure", "unit_price_minor", "amount_minor", "currency_code")
    VALUES ('${id}', 'CONTRACT', '${invoiceId}', '${milestoneId}', 1, 'Foundations',
            1000, 'item', 1000, 1000, 'NGN')`;

  beforeAll(async () => {
    database = await createDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: database.url,
      migrations: registeredMigrations.slice(
        0,
        registeredMigrations.indexOf(InvoiceWorkflow1794400000000),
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

  it('refuses while an older invoice exists', async () => {
    await asReplica(`
      INSERT INTO "invoice"
        ("id", "contract_id", "issued_by_party_id", "billed_to_party_id", "invoice_number",
         "invoice_type", "status", "issue_date", "due_date", "period_start", "period_end",
         "currency_code", "gross_amount_minor", "adjustments_total_minor", "net_payable_minor",
         "amount_paid_minor", "submitted_at", "submitted_by_id", "certified_at", "certified_by_id",
         "rejection_reason")
      VALUES ('OLD', 'C', 'P1', 'P2', 'OLD-1', 'interim', 'void', '2026-01-01', '2026-01-31',
              '2026-01-01', '2026-01-31', 'NGN', 1, 0, 1, 0, now(), 'M', now(), 'M', '')`);
    await expect(withRunner((runner) => migration.up(runner))).rejects.toThrow(
      /Cannot rework invoice: 1 row/,
    );
    expect(await labels('invoice_status_enum')).toContain('void');
    await dataSource.query(`DELETE FROM "invoice" WHERE "id" = 'OLD'`);
  });

  it('rebuilds the status, keeping the type name for the recovery planner', async () => {
    await withRunner((runner) => migration.up(runner));
    expect(await labels('invoice_status_enum')).toEqual([
      'draft',
      'submitted',
      'certified',
      'rejected',
      'cancelled',
      'partially_paid',
      'paid',
    ]);
  });

  it('numbers invoices once per contract and keeps the amounts consistent', async () => {
    await asReplica(invoice('I1', 1, 'draft'));
    await expect(asReplica(invoice('I2', 1, 'draft'))).rejects.toThrow(
      /uq_invoice_number|uq_invoice_sequence/,
    );
    await expect(
      asReplica(invoice('I2', 2, 'draft', { net: 1000 })),
    ).rejects.toThrow(/ck_invoice_amounts/);
  });

  it('records each step with who took it', async () => {
    await expect(
      asReplica(
        `UPDATE "invoice" SET "status" = 'submitted' WHERE "id" = 'I1'`,
      ),
    ).rejects.toThrow(/ck_invoice_submitted/);
    await asReplica(invoice('R1', 3, 'rejected'));
    await expect(
      asReplica(
        `UPDATE "invoice" SET "rejection_reason" = NULL WHERE "id" = 'R1'`,
      ),
    ).rejects.toThrow(/can't change|ck_invoice_rejected/);
  });

  it('lets a rejected invoice be resubmitted once', async () => {
    await asReplica(invoice('N1', 4, 'draft', { resubmits: 'R1' }));
    await expect(
      asReplica(invoice('N2', 5, 'draft', { resubmits: 'R1' })),
    ).rejects.toThrow(/uq_invoice_resubmits/);
  });

  it('fixes a submitted invoice except for its decision and payment', async () => {
    await asReplica(invoice('S1', 6, 'submitted'));
    await expect(
      dataSource.query(
        `UPDATE "invoice" SET "gross_amount_minor" = 2000, "net_payable_minor" = 1900 WHERE "id" = 'S1'`,
      ),
    ).rejects.toThrow(/can't change; resubmit it/);
    // Submit → certify runs end to end in the invoice integration spec; here
    // the fixture ids aren't real, so the payment step starts certified.
    await asReplica(invoice('C1', 7, 'certified'));
    await dataSource.query(
      `UPDATE "invoice" SET "status" = 'partially_paid', "amount_paid_minor" = 400 WHERE "id" = 'C1'`,
    );
    await expect(
      dataSource.query(
        `UPDATE "invoice" SET "period_end" = '2027-01-30' WHERE "id" = 'C1'`,
      ),
    ).rejects.toThrow(/can't change/);
    // A rejected invoice is final.
    await expect(
      dataSource.query(
        `UPDATE "invoice" SET "status" = 'submitted', "rejected_at" = NULL, "rejected_by_id" = NULL, "rejection_reason" = NULL WHERE "id" = 'R1'`,
      ),
    ).rejects.toThrow(/can't change/);
  });

  it('keeps a submitted invoice’s lines as they are', async () => {
    await asReplica(line('L1', 'I1'));
    await expect(
      asReplica(
        `SET LOCAL session_replication_role = origin; ${line('L2', 'S1')}`,
      ),
    ).rejects.toThrow(/lines of a submitted invoice/);
    await expect(asReplica(line('L3', 'I1'))).rejects.toThrow(
      /uq_invoice_line_item_milestone/,
    );
  });

  it('refuses to roll back while invoices exist, then rolls back cleanly', async () => {
    await expect(
      withRunner((runner) => migration.down(runner)),
    ).rejects.toThrow(/Cannot remove the invoice workflow/);
    await asReplica(`DELETE FROM "invoice_line_item"; DELETE FROM "invoice"`);
    await withRunner((runner) => migration.down(runner));
    expect(await labels('invoice_status_enum')).toContain('void');
    await withRunner((runner) => migration.up(runner));
  });
});
