import type { MigrationInterface, QueryRunner } from 'typeorm';

const OLD_STATUSES = [
  'draft',
  'issued',
  'submitted',
  'pending_approval',
  'approved',
  'rejected',
  'paid',
  'partially_paid',
  'overdue',
  'disputed',
  'cancelled',
  'void',
];
const NEW_STATUSES = [
  'draft',
  'submitted',
  'certified',
  'rejected',
  'cancelled',
  'partially_paid',
  'paid',
];
const list = (values: string[]) => values.map((v) => `'${v}'`).join(', ');

/**
 * Invoices (decisions of 30 November 2026): the contractor's finance role
 * drafts and submits an invoice of approved payment milestones; the client's
 * Finance Officer or Finance Director certifies or rejects it. Retention and
 * advance recovery are calculated from the contract's rates; VAT and
 * withholding tax rates are entered per invoice. A rejected invoice stays on
 * file and a new invoice resubmits it. Payments come next.
 *
 * The tables existed since the domain schema but no API wrote them, so `up`
 * refuses if any invoice, line, adjustment or payment exists. Then:
 * - `invoice`: status rebuilt under the same type name; a per-contract
 *   sequence and unique number; tax rates; the invoice it resubmits; its
 *   author; certification note; who rejected it and when. Issue and due
 *   dates, submission, certification and rejection are null until they
 *   happen.
 * - Lines and adjustments gain their contract and follow their invoice on
 *   delete. `invoice_attachment` holds supporting documents.
 * Triggers keep a submitted invoice's content fixed (only its status, the
 * client's decision and the amount paid can change) and its lines,
 * adjustments and attachments fixed once it isn't a draft.
 *
 * `down` refuses while any invoice exists.
 */
export class InvoiceWorkflow1794400000000 implements MigrationInterface {
  name = 'InvoiceWorkflow1794400000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of [
      'invoice',
      'invoice_line_item',
      'invoice_adjustment',
      'payment',
    ]) {
      const [{ count }] = (await queryRunner.query(
        `SELECT COUNT(*)::int AS count FROM "${table}"`,
      )) as Array<{ count: number }>;
      if (Number(count) > 0) {
        throw new Error(
          `Cannot rework ${table}: ${count} row(s) exist, although no API has written invoices before. ` +
            'Review and remove them deliberately before migrating.',
        );
      }
    }

    await queryRunner.query(
      `ALTER TYPE "public"."invoice_status_enum" RENAME TO "invoice_status_enum_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."invoice_status_enum" AS ENUM(${list(NEW_STATUSES)})`,
    );
    await queryRunner.query(`
      ALTER TABLE "invoice"
        ALTER COLUMN "status" TYPE "public"."invoice_status_enum"
        USING "status"::text::"public"."invoice_status_enum"
    `);
    await queryRunner.query(`DROP TYPE "public"."invoice_status_enum_old"`);

    await queryRunner.query(`
      ALTER TABLE "invoice"
        ALTER COLUMN "issue_date" DROP NOT NULL,
        ALTER COLUMN "due_date" DROP NOT NULL,
        ALTER COLUMN "submitted_at" DROP NOT NULL,
        ALTER COLUMN "submitted_by_id" DROP NOT NULL,
        ALTER COLUMN "certified_at" DROP NOT NULL,
        ALTER COLUMN "certified_by_id" DROP NOT NULL,
        ALTER COLUMN "rejection_reason" DROP NOT NULL,
        ADD COLUMN "sequence" integer NOT NULL,
        ADD COLUMN "vat_rate_bps" integer NOT NULL DEFAULT 0,
        ADD COLUMN "withholding_tax_rate_bps" integer NOT NULL DEFAULT 0,
        ADD COLUMN "resubmits_invoice_id" character varying(26),
        ADD COLUMN "created_by_id" character varying(26) NOT NULL,
        ADD COLUMN "certification_note" text,
        ADD COLUMN "rejected_at" TIMESTAMP WITH TIME ZONE,
        ADD COLUMN "rejected_by_id" character varying(26),
        ADD CONSTRAINT "uq_invoice_number" UNIQUE ("contract_id", "invoice_number"),
        ADD CONSTRAINT "uq_invoice_sequence" UNIQUE ("contract_id", "sequence"),
        ADD CONSTRAINT "uq_invoice_resubmits" UNIQUE ("resubmits_invoice_id"),
        ADD CONSTRAINT "ck_invoice_sequence" CHECK ("sequence" > 0),
        ADD CONSTRAINT "ck_invoice_rates" CHECK (
          "vat_rate_bps" BETWEEN 0 AND 10000 AND "withholding_tax_rate_bps" BETWEEN 0 AND 10000
        ),
        ADD CONSTRAINT "ck_invoice_period" CHECK ("period_end" >= "period_start"),
        ADD CONSTRAINT "ck_invoice_amounts" CHECK (
          "gross_amount_minor" >= 0
          AND "net_payable_minor" = "gross_amount_minor" + "adjustments_total_minor"
          AND "amount_paid_minor" BETWEEN 0 AND GREATEST("net_payable_minor", 0)
        ),
        ADD CONSTRAINT "ck_invoice_submitted" CHECK (
          ("status" IN ('draft', 'cancelled'))
            OR ("submitted_at" IS NOT NULL AND "submitted_by_id" IS NOT NULL
                AND "issue_date" IS NOT NULL AND "due_date" IS NOT NULL)
        ),
        ADD CONSTRAINT "ck_invoice_certified" CHECK (
          ("status" IN ('certified', 'partially_paid', 'paid'))
            = ("certified_at" IS NOT NULL AND "certified_by_id" IS NOT NULL)
        ),
        ADD CONSTRAINT "ck_invoice_rejected" CHECK (
          ("status" = 'rejected')
            = ("rejected_at" IS NOT NULL AND "rejected_by_id" IS NOT NULL AND "rejection_reason" IS NOT NULL)
        ),
        ADD CONSTRAINT "ck_invoice_not_self" CHECK ("resubmits_invoice_id" <> "id"),
        ADD CONSTRAINT "fk_invoice_resubmits"
          FOREIGN KEY ("resubmits_invoice_id") REFERENCES "invoice"("id") ON DELETE NO ACTION,
        ADD CONSTRAINT "fk_invoice_created_by"
          FOREIGN KEY ("created_by_id") REFERENCES "company_user"("id") ON DELETE RESTRICT,
        ADD CONSTRAINT "fk_invoice_rejected_by"
          FOREIGN KEY ("rejected_by_id") REFERENCES "company_user"("id") ON DELETE RESTRICT
    `);
    await queryRunner.query(
      `CREATE INDEX "ix_invoice_status" ON "invoice" ("contract_id", "status")`,
    );

    // --- Lines and adjustments: their contract, and their invoice's fate. ---
    await queryRunner.query(`
      ALTER TABLE "invoice_line_item"
        DROP CONSTRAINT "FK_706938143f41efb24ffb55d6d8f",
        DROP CONSTRAINT "FK_e91f11d0f428aad4bb789dac300",
        ADD COLUMN "contract_id" character varying(26) NOT NULL,
        ADD CONSTRAINT "fk_invoice_line_item_invoice"
          FOREIGN KEY ("invoice_id") REFERENCES "invoice"("id") ON DELETE CASCADE,
        ADD CONSTRAINT "fk_invoice_line_item_milestone"
          FOREIGN KEY ("milestone_id") REFERENCES "milestone"("id") ON DELETE NO ACTION,
        ADD CONSTRAINT "fk_invoice_line_item_contract"
          FOREIGN KEY ("contract_id") REFERENCES "contract"("id") ON DELETE CASCADE,
        ADD CONSTRAINT "uq_invoice_line_item_milestone" UNIQUE ("invoice_id", "milestone_id"),
        ADD CONSTRAINT "ck_invoice_line_item_amount" CHECK ("amount_minor" > 0)
    `);
    await queryRunner.query(`
      ALTER TABLE "invoice_adjustment"
        ADD COLUMN "contract_id" character varying(26) NOT NULL,
        ADD CONSTRAINT "fk_invoice_adjustment_contract"
          FOREIGN KEY ("contract_id") REFERENCES "contract"("id") ON DELETE CASCADE,
        ADD CONSTRAINT "uq_invoice_adjustment_type" UNIQUE ("invoice_id", "adjustment_type")
    `);
    await queryRunner.query(`
      CREATE TABLE "invoice_attachment" (
        "id" character varying(26) NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "contract_id" character varying(26) NOT NULL,
        "invoice_id" character varying(26) NOT NULL,
        "document_id" character varying(26) NOT NULL,
        "document_version_id" character varying(26) NOT NULL,
        "caption" character varying(500),
        "position" integer NOT NULL,
        CONSTRAINT "pk_invoice_attachment" PRIMARY KEY ("id"),
        CONSTRAINT "uq_invoice_attachment_document" UNIQUE ("invoice_id", "document_id"),
        CONSTRAINT "fk_invoice_attachment_contract"
          FOREIGN KEY ("contract_id") REFERENCES "contract"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_invoice_attachment_invoice"
          FOREIGN KEY ("invoice_id") REFERENCES "invoice"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_invoice_attachment_document"
          FOREIGN KEY ("document_id") REFERENCES "document"("id") ON DELETE NO ACTION,
        CONSTRAINT "fk_invoice_attachment_version"
          FOREIGN KEY ("document_version_id") REFERENCES "document_version"("id") ON DELETE NO ACTION
      )
    `);

    // --- Once submitted, the content is fixed. --------------------------------
    await queryRunner.query(`
      CREATE FUNCTION "invoice_fixed"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        IF (to_jsonb(NEW) - ARRAY['status', 'certified_at', 'certified_by_id', 'certification_note',
              'rejected_at', 'rejected_by_id', 'rejection_reason', 'amount_paid_minor', 'updated_at'])
           = (to_jsonb(OLD) - ARRAY['status', 'certified_at', 'certified_by_id', 'certification_note',
              'rejected_at', 'rejected_by_id', 'rejection_reason', 'amount_paid_minor', 'updated_at'])
           AND OLD."status" NOT IN ('rejected', 'cancelled', 'paid') THEN
          RETURN NEW;
        END IF;
        RAISE EXCEPTION 'A submitted invoice can''t change; resubmit it as a new invoice.'
          USING ERRCODE = 'check_violation';
      END
      $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER "invoice_fixed"
        BEFORE UPDATE ON "invoice"
        FOR EACH ROW
        WHEN (OLD."status" <> 'draft')
        EXECUTE FUNCTION "invoice_fixed"()
    `);
    await queryRunner.query(`
      CREATE FUNCTION "invoice_parts_fixed"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      DECLARE
        invoice_status text;
      BEGIN
        SELECT "status"::text INTO invoice_status FROM "invoice"
         WHERE "id" = COALESCE(NEW."invoice_id", OLD."invoice_id");
        IF invoice_status IS NULL OR invoice_status = 'draft' THEN
          RETURN COALESCE(NEW, OLD);
        END IF;
        RAISE EXCEPTION 'The lines of a submitted invoice can''t change.'
          USING ERRCODE = 'check_violation';
      END
      $$
    `);
    for (const table of [
      'invoice_line_item',
      'invoice_adjustment',
      'invoice_attachment',
    ]) {
      await queryRunner.query(`
        CREATE TRIGGER "${table}_fixed"
          BEFORE INSERT OR UPDATE OR DELETE ON "${table}"
          FOR EACH ROW EXECUTE FUNCTION "invoice_parts_fixed"()
      `);
    }
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const [{ count }] = (await queryRunner.query(
      `SELECT COUNT(*)::int AS count FROM "invoice"`,
    )) as Array<{ count: number }>;
    if (Number(count) > 0) {
      throw new Error(
        `Cannot remove the invoice workflow: ${count} invoice(s) exist. ` +
          'They are financial records; remove them deliberately before rolling back.',
      );
    }
    for (const table of [
      'invoice_line_item',
      'invoice_adjustment',
      'invoice_attachment',
    ]) {
      await queryRunner.query(`DROP TRIGGER "${table}_fixed" ON "${table}"`);
    }
    await queryRunner.query(`DROP FUNCTION "invoice_parts_fixed"()`);
    await queryRunner.query(`DROP TRIGGER "invoice_fixed" ON "invoice"`);
    await queryRunner.query(`DROP FUNCTION "invoice_fixed"()`);
    await queryRunner.query(`DROP TABLE "invoice_attachment"`);
    await queryRunner.query(`
      ALTER TABLE "invoice_adjustment"
        DROP CONSTRAINT "uq_invoice_adjustment_type",
        DROP CONSTRAINT "fk_invoice_adjustment_contract",
        DROP COLUMN "contract_id"
    `);
    await queryRunner.query(`
      ALTER TABLE "invoice_line_item"
        DROP CONSTRAINT "ck_invoice_line_item_amount",
        DROP CONSTRAINT "uq_invoice_line_item_milestone",
        DROP CONSTRAINT "fk_invoice_line_item_contract",
        DROP CONSTRAINT "fk_invoice_line_item_milestone",
        DROP CONSTRAINT "fk_invoice_line_item_invoice",
        DROP COLUMN "contract_id",
        ADD CONSTRAINT "FK_706938143f41efb24ffb55d6d8f"
          FOREIGN KEY ("invoice_id") REFERENCES "invoice"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
        ADD CONSTRAINT "FK_e91f11d0f428aad4bb789dac300"
          FOREIGN KEY ("milestone_id") REFERENCES "milestone"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
    await queryRunner.query(`DROP INDEX "ix_invoice_status"`);
    await queryRunner.query(`
      ALTER TABLE "invoice"
        DROP CONSTRAINT "fk_invoice_rejected_by",
        DROP CONSTRAINT "fk_invoice_created_by",
        DROP CONSTRAINT "fk_invoice_resubmits",
        DROP CONSTRAINT "ck_invoice_not_self",
        DROP CONSTRAINT "ck_invoice_rejected",
        DROP CONSTRAINT "ck_invoice_certified",
        DROP CONSTRAINT "ck_invoice_submitted",
        DROP CONSTRAINT "ck_invoice_amounts",
        DROP CONSTRAINT "ck_invoice_period",
        DROP CONSTRAINT "ck_invoice_rates",
        DROP CONSTRAINT "ck_invoice_sequence",
        DROP CONSTRAINT "uq_invoice_resubmits",
        DROP CONSTRAINT "uq_invoice_sequence",
        DROP CONSTRAINT "uq_invoice_number",
        DROP COLUMN "rejected_by_id",
        DROP COLUMN "rejected_at",
        DROP COLUMN "certification_note",
        DROP COLUMN "created_by_id",
        DROP COLUMN "resubmits_invoice_id",
        DROP COLUMN "withholding_tax_rate_bps",
        DROP COLUMN "vat_rate_bps",
        DROP COLUMN "sequence",
        ALTER COLUMN "rejection_reason" SET NOT NULL,
        ALTER COLUMN "certified_by_id" SET NOT NULL,
        ALTER COLUMN "certified_at" SET NOT NULL,
        ALTER COLUMN "submitted_by_id" SET NOT NULL,
        ALTER COLUMN "submitted_at" SET NOT NULL,
        ALTER COLUMN "due_date" SET NOT NULL,
        ALTER COLUMN "issue_date" SET NOT NULL
    `);
    await queryRunner.query(
      `ALTER TYPE "public"."invoice_status_enum" RENAME TO "invoice_status_enum_new"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."invoice_status_enum" AS ENUM(${list(OLD_STATUSES)})`,
    );
    await queryRunner.query(`
      ALTER TABLE "invoice"
        ALTER COLUMN "status" TYPE "public"."invoice_status_enum"
        USING "status"::text::"public"."invoice_status_enum"
    `);
    await queryRunner.query(`DROP TYPE "public"."invoice_status_enum_new"`);
  }
}
