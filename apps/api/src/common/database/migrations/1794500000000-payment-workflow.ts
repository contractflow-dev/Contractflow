import type { MigrationInterface, QueryRunner } from 'typeorm';

const OLD_STATUSES = [
  'pending',
  'initiated',
  'processing',
  'authorized',
  'completed',
  'partially_paid',
  'failed',
  'reversed',
  'disputed',
  'cancelled',
  'hold',
];
const NEW_STATUSES = [
  'pending_approval',
  'approved',
  'rejected',
  'cancelled',
  'received',
];
const list = (values: string[]) => values.map((v) => `'${v}'`).join(', ');

/** Columns each status step sets; nothing else on a payment changes. */
const STEP_COLUMNS = {
  approved: ['approved_at', 'approved_by_id'],
  rejected: ['rejected_at', 'rejected_by_id', 'rejection_reason'],
  cancelled: ['cancelled_at', 'cancelled_by_id'],
  received: ['receipt_confirmed_at', 'receipt_confirmed_by_id'],
};
const keys = (columns: string[]) =>
  `ARRAY[${['status', 'updated_at', ...columns].map((c) => `'${c}'`).join(', ')}]`;

/**
 * Payments (decisions of 30 November 2026): the client's Finance Officer or
 * Finance Director records a payment against a certified invoice; a Finance
 * Director other than the recorder approves or rejects it; the contractor's
 * finance role confirms receipt, and only then does the invoice's amount
 * paid move. Several payments can settle one invoice. Payments are in the
 * invoice's currency.
 *
 * The table existed since the domain schema but no API wrote it, so `up`
 * refuses if any payment exists. Then:
 * - Status rebuilt under the same type name (the recovery planner probes it).
 * - Reference, sequence and idempotency key unique per contract, not
 *   globally. The FX columns, decisions, receipt, bank reference and notes
 *   become nullable; FX must stay empty.
 * - Who rejected or cancelled it, when, and why.
 * - Members' foreign keys no longer cascade: payments are financial records.
 *   The invoice's no longer cascades either (both follow the contract).
 * A trigger allows only the workflow's steps, each setting its own columns.
 *
 * `down` refuses while any payment exists.
 */
export class PaymentWorkflow1794500000000 implements MigrationInterface {
  name = 'PaymentWorkflow1794500000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const [{ count }] = (await queryRunner.query(
      `SELECT COUNT(*)::int AS count FROM "payment"`,
    )) as Array<{ count: number }>;
    if (Number(count) > 0) {
      throw new Error(
        `Cannot rework payment: ${count} row(s) exist, although no API has written payments before. ` +
          'Review and remove them deliberately before migrating.',
      );
    }

    await queryRunner.query(
      `ALTER TYPE "public"."payment_status_enum" RENAME TO "payment_status_enum_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."payment_status_enum" AS ENUM(${list(NEW_STATUSES)})`,
    );
    await queryRunner.query(`
      ALTER TABLE "payment"
        ALTER COLUMN "status" TYPE "public"."payment_status_enum"
        USING "status"::text::"public"."payment_status_enum"
    `);
    await queryRunner.query(`DROP TYPE "public"."payment_status_enum_old"`);

    await queryRunner.query(`
      ALTER TABLE "payment"
        DROP CONSTRAINT "UQ_54fc428ca06ce52fd478d8706d8",
        DROP CONSTRAINT "UQ_989fae9e4731f55c44394f53854",
        DROP CONSTRAINT "FK_20cc84d8a2274ae86f551360c11",
        DROP CONSTRAINT "FK_b755d6aa480ae9d7447237ea7ad",
        DROP CONSTRAINT "FK_02d4279bd06693172b963b4cd13",
        DROP CONSTRAINT "FK_b7ea7d01847f79b8af28f2cea33",
        ALTER COLUMN "fx_base_currency_code" DROP NOT NULL,
        ALTER COLUMN "fx_rate_micro" DROP NOT NULL,
        ALTER COLUMN "fx_rate_source" DROP NOT NULL,
        ALTER COLUMN "fx_rate_at" DROP NOT NULL,
        ALTER COLUMN "external_reference" DROP NOT NULL,
        ALTER COLUMN "approved_at" DROP NOT NULL,
        ALTER COLUMN "approved_by_id" DROP NOT NULL,
        ALTER COLUMN "receipt_confirmed_at" DROP NOT NULL,
        ALTER COLUMN "receipt_confirmed_by_id" DROP NOT NULL,
        ALTER COLUMN "notes" DROP NOT NULL,
        ADD COLUMN "sequence" integer NOT NULL,
        ADD COLUMN "rejected_at" TIMESTAMP WITH TIME ZONE,
        ADD COLUMN "rejected_by_id" character varying(26),
        ADD COLUMN "rejection_reason" text,
        ADD COLUMN "cancelled_at" TIMESTAMP WITH TIME ZONE,
        ADD COLUMN "cancelled_by_id" character varying(26),
        ADD CONSTRAINT "uq_payment_reference" UNIQUE ("contract_id", "payment_reference"),
        ADD CONSTRAINT "uq_payment_sequence" UNIQUE ("contract_id", "sequence"),
        ADD CONSTRAINT "uq_payment_idempotency_key" UNIQUE ("contract_id", "idempotency_key"),
        ADD CONSTRAINT "ck_payment_sequence" CHECK ("sequence" > 0),
        ADD CONSTRAINT "ck_payment_amount" CHECK (
          "amount_minor" > 0
          AND "invoice_amount_minor" = "amount_minor"
          AND "invoice_currency_code" = "currency_code"
        ),
        ADD CONSTRAINT "ck_payment_no_fx" CHECK (
          "fx_base_currency_code" IS NULL AND "fx_rate_micro" IS NULL
          AND "fx_rate_source" IS NULL AND "fx_rate_at" IS NULL
        ),
        ADD CONSTRAINT "ck_payment_approved" CHECK (
          ("status" IN ('approved', 'received'))
            = ("approved_at" IS NOT NULL AND "approved_by_id" IS NOT NULL)
        ),
        ADD CONSTRAINT "ck_payment_two_people" CHECK (
          "approved_by_id" IS NULL OR "approved_by_id" <> "recorded_by_id"
        ),
        ADD CONSTRAINT "ck_payment_rejected" CHECK (
          ("status" = 'rejected')
            = ("rejected_at" IS NOT NULL AND "rejected_by_id" IS NOT NULL AND "rejection_reason" IS NOT NULL)
        ),
        ADD CONSTRAINT "ck_payment_cancelled" CHECK (
          ("status" = 'cancelled')
            = ("cancelled_at" IS NOT NULL AND "cancelled_by_id" IS NOT NULL)
        ),
        ADD CONSTRAINT "ck_payment_received" CHECK (
          ("status" = 'received')
            = ("receipt_confirmed_at" IS NOT NULL AND "receipt_confirmed_by_id" IS NOT NULL)
        ),
        ADD CONSTRAINT "fk_payment_invoice"
          FOREIGN KEY ("invoice_id") REFERENCES "invoice"("id") ON DELETE NO ACTION,
        ADD CONSTRAINT "fk_payment_recorded_by"
          FOREIGN KEY ("recorded_by_id") REFERENCES "company_user"("id") ON DELETE RESTRICT,
        ADD CONSTRAINT "fk_payment_approved_by"
          FOREIGN KEY ("approved_by_id") REFERENCES "company_user"("id") ON DELETE RESTRICT,
        ADD CONSTRAINT "fk_payment_rejected_by"
          FOREIGN KEY ("rejected_by_id") REFERENCES "company_user"("id") ON DELETE RESTRICT,
        ADD CONSTRAINT "fk_payment_cancelled_by"
          FOREIGN KEY ("cancelled_by_id") REFERENCES "company_user"("id") ON DELETE RESTRICT,
        ADD CONSTRAINT "fk_payment_receipt_confirmed_by"
          FOREIGN KEY ("receipt_confirmed_by_id") REFERENCES "company_user"("id") ON DELETE RESTRICT
    `);
    await queryRunner.query(
      `CREATE INDEX "ix_payment_invoice" ON "payment" ("contract_id", "invoice_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "ix_payment_status" ON "payment" ("contract_id", "status")`,
    );

    await queryRunner.query(`
      CREATE FUNCTION "payment_steps"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      DECLARE
        changeable text[];
      BEGIN
        changeable := CASE
          WHEN OLD."status" = 'pending_approval' AND NEW."status" = 'approved'
            THEN ${keys(STEP_COLUMNS.approved)}
          WHEN OLD."status" = 'pending_approval' AND NEW."status" = 'rejected'
            THEN ${keys(STEP_COLUMNS.rejected)}
          WHEN OLD."status" = 'pending_approval' AND NEW."status" = 'cancelled'
            THEN ${keys(STEP_COLUMNS.cancelled)}
          WHEN OLD."status" = 'approved' AND NEW."status" = 'received'
            THEN ${keys(STEP_COLUMNS.received)}
          ELSE NULL
        END;
        IF changeable IS NOT NULL AND (to_jsonb(NEW) - changeable) = (to_jsonb(OLD) - changeable) THEN
          RETURN NEW;
        END IF;
        RAISE EXCEPTION 'A payment can''t change except by its next step.'
          USING ERRCODE = 'check_violation';
      END
      $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER "payment_steps"
        BEFORE UPDATE ON "payment"
        FOR EACH ROW EXECUTE FUNCTION "payment_steps"()
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const [{ count }] = (await queryRunner.query(
      `SELECT COUNT(*)::int AS count FROM "payment"`,
    )) as Array<{ count: number }>;
    if (Number(count) > 0) {
      throw new Error(
        `Cannot remove the payment workflow: ${count} payment(s) exist. ` +
          'They are financial records; remove them deliberately before rolling back.',
      );
    }
    await queryRunner.query(`DROP TRIGGER "payment_steps" ON "payment"`);
    await queryRunner.query(`DROP FUNCTION "payment_steps"()`);
    await queryRunner.query(`DROP INDEX "ix_payment_status"`);
    await queryRunner.query(`DROP INDEX "ix_payment_invoice"`);
    await queryRunner.query(`
      ALTER TABLE "payment"
        DROP CONSTRAINT "fk_payment_receipt_confirmed_by",
        DROP CONSTRAINT "fk_payment_cancelled_by",
        DROP CONSTRAINT "fk_payment_rejected_by",
        DROP CONSTRAINT "fk_payment_approved_by",
        DROP CONSTRAINT "fk_payment_recorded_by",
        DROP CONSTRAINT "fk_payment_invoice",
        DROP CONSTRAINT "ck_payment_received",
        DROP CONSTRAINT "ck_payment_cancelled",
        DROP CONSTRAINT "ck_payment_rejected",
        DROP CONSTRAINT "ck_payment_two_people",
        DROP CONSTRAINT "ck_payment_approved",
        DROP CONSTRAINT "ck_payment_no_fx",
        DROP CONSTRAINT "ck_payment_amount",
        DROP CONSTRAINT "ck_payment_sequence",
        DROP CONSTRAINT "uq_payment_idempotency_key",
        DROP CONSTRAINT "uq_payment_sequence",
        DROP CONSTRAINT "uq_payment_reference",
        DROP COLUMN "cancelled_by_id",
        DROP COLUMN "cancelled_at",
        DROP COLUMN "rejection_reason",
        DROP COLUMN "rejected_by_id",
        DROP COLUMN "rejected_at",
        DROP COLUMN "sequence",
        ALTER COLUMN "notes" SET NOT NULL,
        ALTER COLUMN "receipt_confirmed_by_id" SET NOT NULL,
        ALTER COLUMN "receipt_confirmed_at" SET NOT NULL,
        ALTER COLUMN "approved_by_id" SET NOT NULL,
        ALTER COLUMN "approved_at" SET NOT NULL,
        ALTER COLUMN "external_reference" SET NOT NULL,
        ALTER COLUMN "fx_rate_at" SET NOT NULL,
        ALTER COLUMN "fx_rate_source" SET NOT NULL,
        ALTER COLUMN "fx_rate_micro" SET NOT NULL,
        ALTER COLUMN "fx_base_currency_code" SET NOT NULL,
        ADD CONSTRAINT "UQ_54fc428ca06ce52fd478d8706d8" UNIQUE ("payment_reference"),
        ADD CONSTRAINT "UQ_989fae9e4731f55c44394f53854" UNIQUE ("idempotency_key"),
        ADD CONSTRAINT "FK_20cc84d8a2274ae86f551360c11"
          FOREIGN KEY ("invoice_id") REFERENCES "invoice"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        ADD CONSTRAINT "FK_b755d6aa480ae9d7447237ea7ad"
          FOREIGN KEY ("recorded_by_id") REFERENCES "company_user"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        ADD CONSTRAINT "FK_02d4279bd06693172b963b4cd13"
          FOREIGN KEY ("approved_by_id") REFERENCES "company_user"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        ADD CONSTRAINT "FK_b7ea7d01847f79b8af28f2cea33"
          FOREIGN KEY ("receipt_confirmed_by_id") REFERENCES "company_user"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
    await queryRunner.query(
      `ALTER TYPE "public"."payment_status_enum" RENAME TO "payment_status_enum_new"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."payment_status_enum" AS ENUM(${list(OLD_STATUSES)})`,
    );
    await queryRunner.query(`
      ALTER TABLE "payment"
        ALTER COLUMN "status" TYPE "public"."payment_status_enum"
        USING "status"::text::"public"."payment_status_enum"
    `);
    await queryRunner.query(`DROP TYPE "public"."payment_status_enum_new"`);
  }
}
