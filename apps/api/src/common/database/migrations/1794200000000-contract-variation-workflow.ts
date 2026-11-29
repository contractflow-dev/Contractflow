import type { MigrationInterface, QueryRunner } from 'typeorm';

const NEW_STATUSES = [
  'draft',
  'submitted',
  'under_review',
  'more_information_required',
  'resubmitted',
  'pending_second_approval',
  'approved',
  'rejected',
  'withdrawn',
];
const OLD_STATUSES = [
  'draft',
  'submitted',
  'under_review',
  'pending_approval',
  'approved',
  'rejected',
  'negotiating',
  'implemented',
  'cancelled',
  'withdrawn',
];

const list = (values: string[]) => values.map((v) => `'${v}'`).join(', ');

/**
 * The contract variation workflow (Variation Decision Register, D-01 to
 * D-10).
 *
 * `contract_variation` existed since the domain schema but no API ever wrote
 * it, so `up` refuses if it holds any row rather than guess how to convert
 * one. It then gains what a variation must carry: a per-contract sequence and
 * unique reference, justification, category (scope, cost, time or combined,
 * with a CHECK tying the category to the amount and days), signed time
 * adjustment, scope and schedule impact, snapshots of the original value and
 * end date, the approved variation it amends, and the second-approval
 * threshold as calculated. Its status type is rebuilt under the same name
 * with the workflow statuses. `variation_type` stays, nullable and unused,
 * for the recovery planner's enum probe.
 *
 * A trigger refuses any change to an approved, rejected or withdrawn
 * variation (D-06). New tables:
 * - `contract_variation_impact`: the stages and milestones a variation names
 *   (D-10), each row exactly one of the two.
 * - `contract_variation_evidence`: its supporting documents, at a version.
 * - `contract_variation_approval`: one row per client decision step (the
 *   Client Project Manager's, and the Company Administrator's second one).
 * - `contract_variation_history`: every action with actor, company, role,
 *   reason and before/after values (D-09).
 * Approval and history rows can't be updated (triggers).
 *
 * Keys to records that also follow the contract on delete (stages,
 * milestones, documents, another variation) are NO ACTION, checked at the
 * end of the statement, so deleting a whole contract still cascades; on its
 * own, a referenced record can't be deleted.
 *
 * `down` refuses while any variation row exists.
 */
export class ContractVariationWorkflow1794200000000 implements MigrationInterface {
  name = 'ContractVariationWorkflow1794200000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const [{ count }] = (await queryRunner.query(
      `SELECT COUNT(*)::int AS count FROM "contract_variation"`,
    )) as Array<{ count: number }>;
    if (Number(count) > 0) {
      throw new Error(
        `Cannot rework contract_variation: ${count} row(s) exist, although ` +
          'no API has written variations before. Review and remove them ' +
          'deliberately before migrating.',
      );
    }

    // --- Status: rebuilt under the same type name. -------------------------
    await queryRunner.query(
      `ALTER TYPE "public"."contract_variation_status_enum" RENAME TO "contract_variation_status_enum_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."contract_variation_status_enum" AS ENUM(${list(NEW_STATUSES)})`,
    );
    await queryRunner.query(`
      ALTER TABLE "contract_variation"
        ALTER COLUMN "status" TYPE "public"."contract_variation_status_enum"
        USING "status"::text::"public"."contract_variation_status_enum"
    `);
    await queryRunner.query(
      `DROP TYPE "public"."contract_variation_status_enum_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."contract_variation_category_enum" AS ENUM('scope', 'cost', 'time', 'combined')`,
    );

    // --- The variation's own fields. ----------------------------------------
    await queryRunner.query(`
      ALTER TABLE "contract_variation"
        ALTER COLUMN "variation_type" DROP NOT NULL,
        ALTER COLUMN "submitted_at" DROP NOT NULL,
        ALTER COLUMN "submitted_by_id" DROP NOT NULL,
        ALTER COLUMN "decided_at" DROP NOT NULL,
        ALTER COLUMN "decided_by_id" DROP NOT NULL,
        ALTER COLUMN "decision_note" DROP NOT NULL,
        ADD COLUMN "sequence" integer NOT NULL,
        ADD COLUMN "justification" text NOT NULL,
        ADD COLUMN "category" "public"."contract_variation_category_enum" NOT NULL,
        ADD COLUMN "scope_impact" text,
        ADD COLUMN "schedule_impact" text,
        ADD COLUMN "original_value_minor" bigint NOT NULL,
        ADD COLUMN "original_end_date" date NOT NULL,
        ADD COLUMN "supersedes_variation_id" character varying(26),
        ADD COLUMN "requires_second_approval" boolean,
        ADD COLUMN "threshold_snapshot" jsonb,
        ADD COLUMN "created_by_id" character varying(26) NOT NULL
    `);
    await queryRunner.query(
      `ALTER TABLE "contract_variation" RENAME COLUMN "time_extension_days" TO "time_adjustment_days"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contract_variation" RENAME COLUMN "decision_note" TO "decision_reason"`,
    );
    await queryRunner.query(`
      ALTER TABLE "contract_variation"
        ADD CONSTRAINT "uq_contract_variation_reference" UNIQUE ("contract_id", "reference_number"),
        ADD CONSTRAINT "uq_contract_variation_sequence" UNIQUE ("contract_id", "sequence"),
        ADD CONSTRAINT "ck_contract_variation_sequence" CHECK ("sequence" > 0),
        ADD CONSTRAINT "ck_contract_variation_text" CHECK (
          btrim("title") <> '' AND btrim("description") <> '' AND btrim("justification") <> ''
        ),
        ADD CONSTRAINT "ck_contract_variation_category" CHECK (
          ("category" = 'scope' AND "amount_delta_minor" = 0 AND "time_adjustment_days" = 0)
          OR ("category" = 'cost' AND "amount_delta_minor" <> 0 AND "time_adjustment_days" = 0)
          OR ("category" = 'time' AND "amount_delta_minor" = 0 AND "time_adjustment_days" <> 0)
          OR ("category" = 'combined' AND ("amount_delta_minor" <> 0 OR "time_adjustment_days" <> 0))
        ),
        ADD CONSTRAINT "ck_contract_variation_submitted" CHECK (
          "status" IN ('draft', 'withdrawn') OR ("submitted_at" IS NOT NULL AND "submitted_by_id" IS NOT NULL)
        ),
        ADD CONSTRAINT "ck_contract_variation_decided" CHECK (
          ("status" IN ('approved', 'rejected', 'withdrawn'))
            = ("decided_at" IS NOT NULL AND "decided_by_id" IS NOT NULL AND "decision_reason" IS NOT NULL)
        ),
        ADD CONSTRAINT "ck_contract_variation_not_self" CHECK ("supersedes_variation_id" <> "id"),
        ADD CONSTRAINT "fk_contract_variation_supersedes"
          FOREIGN KEY ("supersedes_variation_id") REFERENCES "contract_variation"("id") ON DELETE NO ACTION,
        ADD CONSTRAINT "fk_contract_variation_created_by"
          FOREIGN KEY ("created_by_id") REFERENCES "company_user"("id") ON DELETE RESTRICT
    `);
    await queryRunner.query(`
      CREATE INDEX "ix_contract_variation_status"
        ON "contract_variation" ("contract_id", "status")
    `);
    await queryRunner.query(`
      CREATE FUNCTION "contract_variation_final"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'An approved, rejected or withdrawn variation can''t change.'
          USING ERRCODE = 'check_violation';
      END
      $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER "contract_variation_final"
        BEFORE UPDATE ON "contract_variation"
        FOR EACH ROW
        WHEN (OLD."status" IN ('approved', 'rejected', 'withdrawn'))
        EXECUTE FUNCTION "contract_variation_final"()
    `);

    // --- Stages and milestones it names (D-10). ------------------------------
    await queryRunner.query(`
      CREATE TABLE "contract_variation_impact" (
        "id" character varying(26) NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "contract_id" character varying(26) NOT NULL,
        "variation_id" character varying(26) NOT NULL,
        "contract_stage_id" character varying(26),
        "milestone_id" character varying(26),
        CONSTRAINT "pk_contract_variation_impact" PRIMARY KEY ("id"),
        CONSTRAINT "ck_contract_variation_impact_one"
          CHECK (("contract_stage_id" IS NULL) <> ("milestone_id" IS NULL)),
        CONSTRAINT "uq_contract_variation_impact_stage" UNIQUE ("variation_id", "contract_stage_id"),
        CONSTRAINT "uq_contract_variation_impact_milestone" UNIQUE ("variation_id", "milestone_id"),
        CONSTRAINT "fk_contract_variation_impact_contract"
          FOREIGN KEY ("contract_id") REFERENCES "contract"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_contract_variation_impact_variation"
          FOREIGN KEY ("variation_id") REFERENCES "contract_variation"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_contract_variation_impact_stage"
          FOREIGN KEY ("contract_stage_id") REFERENCES "contract_stage"("id") ON DELETE NO ACTION,
        CONSTRAINT "fk_contract_variation_impact_milestone"
          FOREIGN KEY ("milestone_id") REFERENCES "milestone"("id") ON DELETE NO ACTION
      )
    `);

    // --- Supporting documents. ------------------------------------------------
    await queryRunner.query(`
      CREATE TABLE "contract_variation_evidence" (
        "id" character varying(26) NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "contract_id" character varying(26) NOT NULL,
        "variation_id" character varying(26) NOT NULL,
        "document_id" character varying(26) NOT NULL,
        "document_version_id" character varying(26) NOT NULL,
        "caption" character varying(500),
        "position" integer NOT NULL,
        CONSTRAINT "pk_contract_variation_evidence" PRIMARY KEY ("id"),
        CONSTRAINT "uq_contract_variation_evidence_document" UNIQUE ("variation_id", "document_id"),
        CONSTRAINT "ck_contract_variation_evidence_position" CHECK ("position" > 0),
        CONSTRAINT "fk_contract_variation_evidence_contract"
          FOREIGN KEY ("contract_id") REFERENCES "contract"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_contract_variation_evidence_variation"
          FOREIGN KEY ("variation_id") REFERENCES "contract_variation"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_contract_variation_evidence_document"
          FOREIGN KEY ("document_id") REFERENCES "document"("id") ON DELETE NO ACTION,
        CONSTRAINT "fk_contract_variation_evidence_version"
          FOREIGN KEY ("document_version_id") REFERENCES "document_version"("id") ON DELETE NO ACTION
      )
    `);

    // --- Client decisions: one row per step. ------------------------------
    await queryRunner.query(`
      CREATE TABLE "contract_variation_approval" (
        "id" character varying(26) NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "contract_id" character varying(26) NOT NULL,
        "variation_id" character varying(26) NOT NULL,
        "step" character varying(20) NOT NULL,
        "decision" character varying(20) NOT NULL,
        "decided_by_id" character varying(26) NOT NULL,
        "decided_by_company_id" character varying(26) NOT NULL,
        "reason" text NOT NULL,
        "decided_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT "pk_contract_variation_approval" PRIMARY KEY ("id"),
        CONSTRAINT "uq_contract_variation_approval_step" UNIQUE ("variation_id", "step"),
        CONSTRAINT "ck_contract_variation_approval_step" CHECK ("step" IN ('initial', 'second')),
        CONSTRAINT "ck_contract_variation_approval_decision" CHECK ("decision" IN ('approved', 'rejected')),
        CONSTRAINT "ck_contract_variation_approval_reason" CHECK (btrim("reason") <> ''),
        CONSTRAINT "fk_contract_variation_approval_contract"
          FOREIGN KEY ("contract_id") REFERENCES "contract"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_contract_variation_approval_variation"
          FOREIGN KEY ("variation_id") REFERENCES "contract_variation"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_contract_variation_approval_member"
          FOREIGN KEY ("decided_by_id") REFERENCES "company_user"("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_contract_variation_approval_company"
          FOREIGN KEY ("decided_by_company_id") REFERENCES "company"("id") ON DELETE RESTRICT
      )
    `);

    // --- History (D-09). ----------------------------------------------------
    await queryRunner.query(`
      CREATE TABLE "contract_variation_history" (
        "id" character varying(26) NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "contract_id" character varying(26) NOT NULL,
        "variation_id" character varying(26) NOT NULL,
        "action" character varying(40) NOT NULL,
        "from_status" character varying(40),
        "to_status" character varying(40),
        "actor_company_user_id" character varying(26) NOT NULL,
        "actor_company_id" character varying(26) NOT NULL,
        "actor_role" character varying(60) NOT NULL,
        "reason" text,
        "before" jsonb,
        "after" jsonb,
        "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "occurred_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT "pk_contract_variation_history" PRIMARY KEY ("id"),
        CONSTRAINT "fk_contract_variation_history_contract"
          FOREIGN KEY ("contract_id") REFERENCES "contract"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_contract_variation_history_variation"
          FOREIGN KEY ("variation_id") REFERENCES "contract_variation"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_contract_variation_history_actor"
          FOREIGN KEY ("actor_company_user_id") REFERENCES "company_user"("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_contract_variation_history_company"
          FOREIGN KEY ("actor_company_id") REFERENCES "company"("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "ix_contract_variation_history_variation"
        ON "contract_variation_history" ("contract_id", "variation_id", "occurred_at")
    `);
    await queryRunner.query(`
      CREATE FUNCTION "contract_variation_record_immutable"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'Variation decisions and history can''t be changed.'
          USING ERRCODE = 'check_violation';
      END
      $$
    `);
    for (const table of [
      'contract_variation_approval',
      'contract_variation_history',
    ]) {
      await queryRunner.query(`
        CREATE TRIGGER "${table}_immutable"
          BEFORE UPDATE ON "${table}"
          FOR EACH ROW EXECUTE FUNCTION "contract_variation_record_immutable"()
      `);
    }
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const [{ count }] = (await queryRunner.query(
      `SELECT COUNT(*)::int AS count FROM "contract_variation"`,
    )) as Array<{ count: number }>;
    if (Number(count) > 0) {
      throw new Error(
        `Cannot remove the variation workflow: ${count} variation(s) exist. ` +
          'They are contract records; remove them deliberately before rolling back.',
      );
    }
    for (const table of [
      'contract_variation_history',
      'contract_variation_approval',
      'contract_variation_evidence',
      'contract_variation_impact',
    ]) {
      await queryRunner.query(`DROP TABLE "${table}"`);
    }
    await queryRunner.query(
      `DROP FUNCTION "contract_variation_record_immutable"()`,
    );
    await queryRunner.query(
      `DROP TRIGGER "contract_variation_final" ON "contract_variation"`,
    );
    await queryRunner.query(`DROP FUNCTION "contract_variation_final"()`);
    await queryRunner.query(`DROP INDEX "ix_contract_variation_status"`);
    await queryRunner.query(`
      ALTER TABLE "contract_variation"
        DROP CONSTRAINT "fk_contract_variation_created_by",
        DROP CONSTRAINT "fk_contract_variation_supersedes",
        DROP CONSTRAINT "ck_contract_variation_not_self",
        DROP CONSTRAINT "ck_contract_variation_decided",
        DROP CONSTRAINT "ck_contract_variation_submitted",
        DROP CONSTRAINT "ck_contract_variation_category",
        DROP CONSTRAINT "ck_contract_variation_text",
        DROP CONSTRAINT "ck_contract_variation_sequence",
        DROP CONSTRAINT "uq_contract_variation_sequence",
        DROP CONSTRAINT "uq_contract_variation_reference"
    `);
    await queryRunner.query(
      `ALTER TABLE "contract_variation" RENAME COLUMN "decision_reason" TO "decision_note"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contract_variation" RENAME COLUMN "time_adjustment_days" TO "time_extension_days"`,
    );
    await queryRunner.query(`
      ALTER TABLE "contract_variation"
        DROP COLUMN "created_by_id",
        DROP COLUMN "threshold_snapshot",
        DROP COLUMN "requires_second_approval",
        DROP COLUMN "supersedes_variation_id",
        DROP COLUMN "original_end_date",
        DROP COLUMN "original_value_minor",
        DROP COLUMN "schedule_impact",
        DROP COLUMN "scope_impact",
        DROP COLUMN "category",
        DROP COLUMN "justification",
        DROP COLUMN "sequence",
        ALTER COLUMN "decision_note" SET NOT NULL,
        ALTER COLUMN "decided_by_id" SET NOT NULL,
        ALTER COLUMN "decided_at" SET NOT NULL,
        ALTER COLUMN "submitted_by_id" SET NOT NULL,
        ALTER COLUMN "submitted_at" SET NOT NULL,
        ALTER COLUMN "variation_type" SET NOT NULL
    `);
    await queryRunner.query(
      `DROP TYPE "public"."contract_variation_category_enum"`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."contract_variation_status_enum" RENAME TO "contract_variation_status_enum_new"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."contract_variation_status_enum" AS ENUM(${list(OLD_STATUSES)})`,
    );
    await queryRunner.query(`
      ALTER TABLE "contract_variation"
        ALTER COLUMN "status" TYPE "public"."contract_variation_status_enum"
        USING "status"::text::"public"."contract_variation_status_enum"
    `);
    await queryRunner.query(
      `DROP TYPE "public"."contract_variation_status_enum_new"`,
    );
  }
}
