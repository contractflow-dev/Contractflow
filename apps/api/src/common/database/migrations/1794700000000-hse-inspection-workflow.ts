import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * HSE inspections and findings (decisions of 1 December 2026): either
 * side's HSE roles schedule and carry out their own inspections, record the
 * findings item by item, and complete the inspection with an overall
 * result. An outside inspector (a regulator, an auditor) is recorded by
 * name against the member who stays accountable. The other side reads an
 * inspection once it is completed. A non-compliant finding can raise
 * corrective actions; a high-risk one must have one before the inspection
 * completes.
 *
 * The tables existed since the domain schema but no API wrote them, so `up`
 * refuses if any inspection, finding or finding action exists. Then:
 * - `hse_inspection`: per-contract sequence and unique reference; the side
 *   that runs it; when it started, completed or was cancelled, by whom and
 *   why. When it was conducted, the result, score and summary stay null
 *   until completion; the outside inspector is optional.
 * - `hse_inspection_finding`: its contract, an item number unique within
 *   the inspection, an optional recommendation.
 * - A finding with corrective actions can't be deleted.
 * - Members' foreign keys no longer cascade: these are safety records.
 * Triggers keep a completed or cancelled inspection as it is, and its
 * findings change only while it is in progress.
 *
 * `down` refuses while any inspection exists.
 */
export class HseInspectionWorkflow1794700000000 implements MigrationInterface {
  name = 'HseInspectionWorkflow1794700000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    for (const [table, where] of [
      ['hse_inspection', 'TRUE'],
      ['hse_inspection_finding', 'TRUE'],
      ['hse_corrective_action', '"hse_inspection_finding_id" IS NOT NULL'],
    ] as const) {
      const [{ count }] = (await queryRunner.query(
        `SELECT COUNT(*)::int AS count FROM "${table}" WHERE ${where}`,
      )) as Array<{ count: number }>;
      if (Number(count) > 0) {
        throw new Error(
          `Cannot rework ${table}: ${count} row(s) exist, although no API has written HSE inspections before. ` +
            'Review and remove them deliberately before migrating.',
        );
      }
    }

    // --- Inspections ---------------------------------------------------------------
    await queryRunner.query(`
      ALTER TABLE "hse_inspection"
        DROP CONSTRAINT "FK_e09a0afdc78b25e7937674b7e70",
        DROP CONSTRAINT "FK_f75be37ae4db82375b422afbeff",
        ALTER COLUMN "conducted_at" DROP NOT NULL,
        ALTER COLUMN "external_inspector_first_name" DROP NOT NULL,
        ALTER COLUMN "external_inspector_last_name" DROP NOT NULL,
        ALTER COLUMN "external_inspector_organization" DROP NOT NULL,
        ALTER COLUMN "overall_result" DROP NOT NULL,
        ALTER COLUMN "score_bps" DROP NOT NULL,
        ALTER COLUMN "summary" DROP NOT NULL,
        ADD COLUMN "sequence" integer NOT NULL,
        ADD COLUMN "contract_party_id" character varying(26) NOT NULL,
        ADD COLUMN "started_at" TIMESTAMP WITH TIME ZONE,
        ADD COLUMN "completed_at" TIMESTAMP WITH TIME ZONE,
        ADD COLUMN "completed_by_id" character varying(26),
        ADD COLUMN "cancelled_at" TIMESTAMP WITH TIME ZONE,
        ADD COLUMN "cancelled_by_id" character varying(26),
        ADD COLUMN "cancellation_reason" text,
        ADD CONSTRAINT "uq_hse_inspection_reference" UNIQUE ("contract_id", "reference_number"),
        ADD CONSTRAINT "uq_hse_inspection_sequence" UNIQUE ("contract_id", "sequence"),
        ADD CONSTRAINT "ck_hse_inspection_numbers" CHECK (
          "sequence" > 0
          AND ("score_bps" IS NULL OR "score_bps" BETWEEN 0 AND 10000)
        ),
        ADD CONSTRAINT "ck_hse_inspection_external" CHECK (
          ("external_inspector_first_name" IS NULL) = ("external_inspector_last_name" IS NULL)
          AND ("external_inspector_organization" IS NULL OR "external_inspector_first_name" IS NOT NULL)
        ),
        ADD CONSTRAINT "ck_hse_inspection_started" CHECK (
          "status" NOT IN ('in_progress', 'completed') OR "started_at" IS NOT NULL
        ),
        ADD CONSTRAINT "ck_hse_inspection_completed" CHECK (
          ("status" = 'completed') = (
            "completed_at" IS NOT NULL AND "completed_by_id" IS NOT NULL
            AND "conducted_at" IS NOT NULL AND "overall_result" IS NOT NULL
            AND "summary" IS NOT NULL
          )
        ),
        ADD CONSTRAINT "ck_hse_inspection_cancelled" CHECK (
          ("status" = 'cancelled')
            = ("cancelled_at" IS NOT NULL AND "cancelled_by_id" IS NOT NULL AND "cancellation_reason" IS NOT NULL)
        ),
        ADD CONSTRAINT "fk_hse_inspection_site"
          FOREIGN KEY ("contract_site_id") REFERENCES "contract_site"("id") ON DELETE NO ACTION,
        ADD CONSTRAINT "fk_hse_inspection_party"
          FOREIGN KEY ("contract_party_id") REFERENCES "contract_party"("id") ON DELETE NO ACTION,
        ADD CONSTRAINT "fk_hse_inspection_inspector"
          FOREIGN KEY ("inspector_company_user_id") REFERENCES "company_user"("id") ON DELETE RESTRICT,
        ADD CONSTRAINT "fk_hse_inspection_completed_by"
          FOREIGN KEY ("completed_by_id") REFERENCES "company_user"("id") ON DELETE RESTRICT,
        ADD CONSTRAINT "fk_hse_inspection_cancelled_by"
          FOREIGN KEY ("cancelled_by_id") REFERENCES "company_user"("id") ON DELETE RESTRICT
    `);
    await queryRunner.query(
      `CREATE INDEX "ix_hse_inspection_status" ON "hse_inspection" ("contract_id", "status")`,
    );

    // --- Findings ------------------------------------------------------------------
    await queryRunner.query(`
      ALTER TABLE "hse_inspection_finding"
        ALTER COLUMN "recommendation" DROP NOT NULL,
        ADD COLUMN "contract_id" character varying(26) NOT NULL,
        ADD CONSTRAINT "uq_hse_inspection_finding_item" UNIQUE ("hse_inspection_id", "item_number"),
        ADD CONSTRAINT "ck_hse_inspection_finding_item" CHECK ("item_number" > 0),
        ADD CONSTRAINT "fk_hse_inspection_finding_contract"
          FOREIGN KEY ("contract_id") REFERENCES "contract"("id") ON DELETE CASCADE
    `);

    // --- A finding's corrective actions keep it --------------------------------------
    await queryRunner.query(`
      ALTER TABLE "hse_corrective_action"
        DROP CONSTRAINT "FK_5b6fd195e473638c23fd7a0660b",
        ADD CONSTRAINT "fk_hse_corrective_action_finding"
          FOREIGN KEY ("hse_inspection_finding_id") REFERENCES "hse_inspection_finding"("id") ON DELETE RESTRICT
    `);
    await queryRunner.query(
      `CREATE INDEX "ix_hse_corrective_action_finding" ON "hse_corrective_action" ("hse_inspection_finding_id")`,
    );

    // --- What completing or cancelling fixes ---------------------------------------
    await queryRunner.query(`
      CREATE FUNCTION "hse_inspection_decided"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'A completed or cancelled inspection can''t change.'
          USING ERRCODE = 'check_violation';
      END
      $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER "hse_inspection_decided"
        BEFORE UPDATE ON "hse_inspection"
        FOR EACH ROW
        WHEN (OLD."status" IN ('completed', 'cancelled'))
        EXECUTE FUNCTION "hse_inspection_decided"()
    `);
    await queryRunner.query(`
      CREATE FUNCTION "hse_inspection_finding_fixed"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      DECLARE
        inspection_status text;
      BEGIN
        SELECT "status"::text INTO inspection_status FROM "hse_inspection"
         WHERE "id" = COALESCE(NEW."hse_inspection_id", OLD."hse_inspection_id");
        IF inspection_status IS NULL OR inspection_status = 'in_progress' THEN
          RETURN COALESCE(NEW, OLD);
        END IF;
        RAISE EXCEPTION 'Findings are recorded while the inspection is in progress.'
          USING ERRCODE = 'check_violation';
      END
      $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER "hse_inspection_finding_fixed"
        BEFORE INSERT OR UPDATE OR DELETE ON "hse_inspection_finding"
        FOR EACH ROW EXECUTE FUNCTION "hse_inspection_finding_fixed"()
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const [{ count }] = (await queryRunner.query(
      `SELECT COUNT(*)::int AS count FROM "hse_inspection"`,
    )) as Array<{ count: number }>;
    if (Number(count) > 0) {
      throw new Error(
        `Cannot remove the HSE inspection workflow: ${count} inspection(s) exist. ` +
          'They are safety records; remove them deliberately before rolling back.',
      );
    }
    await queryRunner.query(
      `DROP TRIGGER "hse_inspection_finding_fixed" ON "hse_inspection_finding"`,
    );
    await queryRunner.query(`DROP FUNCTION "hse_inspection_finding_fixed"()`);
    await queryRunner.query(
      `DROP TRIGGER "hse_inspection_decided" ON "hse_inspection"`,
    );
    await queryRunner.query(`DROP FUNCTION "hse_inspection_decided"()`);

    await queryRunner.query(`DROP INDEX "ix_hse_corrective_action_finding"`);
    await queryRunner.query(`
      ALTER TABLE "hse_corrective_action"
        DROP CONSTRAINT "fk_hse_corrective_action_finding",
        ADD CONSTRAINT "FK_5b6fd195e473638c23fd7a0660b"
          FOREIGN KEY ("hse_inspection_finding_id") REFERENCES "hse_inspection_finding"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);

    await queryRunner.query(`DELETE FROM "hse_inspection_finding"`);
    await queryRunner.query(`
      ALTER TABLE "hse_inspection_finding"
        DROP CONSTRAINT "fk_hse_inspection_finding_contract",
        DROP CONSTRAINT "ck_hse_inspection_finding_item",
        DROP CONSTRAINT "uq_hse_inspection_finding_item",
        DROP COLUMN "contract_id",
        ALTER COLUMN "recommendation" SET NOT NULL
    `);

    await queryRunner.query(`DROP INDEX "ix_hse_inspection_status"`);
    await queryRunner.query(`
      ALTER TABLE "hse_inspection"
        DROP CONSTRAINT "fk_hse_inspection_cancelled_by",
        DROP CONSTRAINT "fk_hse_inspection_completed_by",
        DROP CONSTRAINT "fk_hse_inspection_inspector",
        DROP CONSTRAINT "fk_hse_inspection_party",
        DROP CONSTRAINT "fk_hse_inspection_site",
        DROP CONSTRAINT "ck_hse_inspection_cancelled",
        DROP CONSTRAINT "ck_hse_inspection_completed",
        DROP CONSTRAINT "ck_hse_inspection_started",
        DROP CONSTRAINT "ck_hse_inspection_external",
        DROP CONSTRAINT "ck_hse_inspection_numbers",
        DROP CONSTRAINT "uq_hse_inspection_sequence",
        DROP CONSTRAINT "uq_hse_inspection_reference",
        DROP COLUMN "cancellation_reason",
        DROP COLUMN "cancelled_by_id",
        DROP COLUMN "cancelled_at",
        DROP COLUMN "completed_by_id",
        DROP COLUMN "completed_at",
        DROP COLUMN "started_at",
        DROP COLUMN "contract_party_id",
        DROP COLUMN "sequence",
        ALTER COLUMN "summary" SET NOT NULL,
        ALTER COLUMN "score_bps" SET NOT NULL,
        ALTER COLUMN "overall_result" SET NOT NULL,
        ALTER COLUMN "external_inspector_organization" SET NOT NULL,
        ALTER COLUMN "external_inspector_last_name" SET NOT NULL,
        ALTER COLUMN "external_inspector_first_name" SET NOT NULL,
        ALTER COLUMN "conducted_at" SET NOT NULL,
        ADD CONSTRAINT "FK_e09a0afdc78b25e7937674b7e70"
          FOREIGN KEY ("contract_site_id") REFERENCES "contract_site"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        ADD CONSTRAINT "FK_f75be37ae4db82375b422afbeff"
          FOREIGN KEY ("inspector_company_user_id") REFERENCES "company_user"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
  }
}
