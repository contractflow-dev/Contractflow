import type { MigrationInterface, QueryRunner } from 'typeorm';

const OLD_STATUSES = [
  'on_schedule',
  'ahead_of_schedule',
  'behind_schedule',
  'delayed',
  'suspended',
  'completed',
  'at_risk',
  'hold',
  'closed',
];
const list = (values: string[]) => values.map((v) => `'${v}'`).join(', ');
const LINE_TABLES = [
  'site_daily_log_labour',
  'site_daily_log_equipment',
  'site_daily_log_visitor',
];

/**
 * Daily site logs (decisions of 29 November 2026): the contractor's Project
 * Lead or Site Supervisor writes one log per site per day as a draft and
 * submits it; the client reads it. A submitted log never changes: a
 * correction is a new version, and the version it replaces becomes
 * superseded. Missing days count every calendar day.
 *
 * The tables existed since the domain schema but no API wrote them, so `up`
 * refuses if any holds a row. Then:
 * - `site_daily_log`: status rebuilt under the same type name (draft,
 *   submitted, superseded); version, the version it corrects and why;
 *   other delay minutes and cause; the author. Optional text and the
 *   temperature become nullable; submission is null for a draft; the unused
 *   approval columns are dropped. One current first version per site and
 *   day, and one open correction per version (partial unique indexes).
 * - The labour, equipment and visitor lines gain their contract (for
 *   contract-scoped reads), follow their log on delete, and take nullable
 *   remarks; a visitor's times become times of day on the log date.
 * - `site_daily_log_attachment`: photos and documents, at a version.
 * Triggers refuse any change to a submitted or superseded log other than
 * superseding it, and any change to the lines of a log that isn't a draft.
 *
 * `down` refuses while any log exists.
 */
export class SiteDailyLogWorkflow1794300000000 implements MigrationInterface {
  name = 'SiteDailyLogWorkflow1794300000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of ['site_daily_log', ...LINE_TABLES]) {
      const [{ count }] = (await queryRunner.query(
        `SELECT COUNT(*)::int AS count FROM "${table}"`,
      )) as Array<{ count: number }>;
      if (Number(count) > 0) {
        throw new Error(
          `Cannot rework ${table}: ${count} row(s) exist, although no API ` +
            'has written daily logs before. Review and remove them deliberately before migrating.',
        );
      }
    }

    // --- Status, under the same type name. ----------------------------------
    await queryRunner.query(
      `ALTER TYPE "public"."site_daily_log_status_enum" RENAME TO "site_daily_log_status_enum_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."site_daily_log_status_enum" AS ENUM('draft', 'submitted', 'superseded')`,
    );
    await queryRunner.query(`
      ALTER TABLE "site_daily_log"
        ALTER COLUMN "status" TYPE "public"."site_daily_log_status_enum"
        USING "status"::text::"public"."site_daily_log_status_enum"
    `);
    await queryRunner.query(
      `DROP TYPE "public"."site_daily_log_status_enum_old"`,
    );

    // --- The log. -------------------------------------------------------------
    await queryRunner.query(`
      ALTER TABLE "site_daily_log"
        DROP CONSTRAINT "FK_4e6e69ae84e10e2ea360245ff86",
        DROP COLUMN "approved_at",
        DROP COLUMN "approved_by_id",
        DROP COLUMN "rejection_reason",
        ALTER COLUMN "temperature_celsius" DROP NOT NULL,
        ALTER COLUMN "work_planned_next" DROP NOT NULL,
        ALTER COLUMN "issues_and_delays" DROP NOT NULL,
        ALTER COLUMN "submitted_at" DROP NOT NULL,
        ALTER COLUMN "submitted_by_id" DROP NOT NULL,
        ADD COLUMN "version" integer NOT NULL DEFAULT 1,
        ADD COLUMN "supersedes_log_id" character varying(26),
        ADD COLUMN "correction_reason" text,
        ADD COLUMN "delay_minutes" integer NOT NULL DEFAULT 0,
        ADD COLUMN "delay_cause" text,
        ADD COLUMN "created_by_id" character varying(26) NOT NULL,
        ADD CONSTRAINT "ck_site_daily_log_version" CHECK ("version" >= 1),
        ADD CONSTRAINT "ck_site_daily_log_minutes" CHECK (
          "weather_delay_minutes" BETWEEN 0 AND 1440 AND "delay_minutes" BETWEEN 0 AND 1440
        ),
        ADD CONSTRAINT "ck_site_daily_log_temperature" CHECK (
          "temperature_celsius" IS NULL OR "temperature_celsius" BETWEEN -60 AND 70
        ),
        ADD CONSTRAINT "ck_site_daily_log_work" CHECK (btrim("work_performed") <> ''),
        ADD CONSTRAINT "ck_site_daily_log_submitted" CHECK (
          ("status" = 'draft') = ("submitted_at" IS NULL)
          AND ("submitted_at" IS NULL) = ("submitted_by_id" IS NULL)
        ),
        ADD CONSTRAINT "ck_site_daily_log_correction" CHECK (
          ("supersedes_log_id" IS NULL) = ("version" = 1)
          AND ("supersedes_log_id" IS NULL) = ("correction_reason" IS NULL)
        ),
        ADD CONSTRAINT "ck_site_daily_log_not_self" CHECK ("supersedes_log_id" <> "id"),
        ADD CONSTRAINT "fk_site_daily_log_supersedes"
          FOREIGN KEY ("supersedes_log_id") REFERENCES "site_daily_log"("id") ON DELETE NO ACTION,
        ADD CONSTRAINT "fk_site_daily_log_created_by"
          FOREIGN KEY ("created_by_id") REFERENCES "company_user"("id") ON DELETE RESTRICT
    `);
    // One first version per site and day that isn't superseded; one open
    // correction per version.
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_site_daily_log_day"
        ON "site_daily_log" ("contract_site_id", "log_date")
        WHERE "supersedes_log_id" IS NULL AND "status" <> 'superseded'
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_site_daily_log_open_correction"
        ON "site_daily_log" ("supersedes_log_id")
        WHERE "supersedes_log_id" IS NOT NULL AND "status" = 'draft'
    `);
    await queryRunner.query(`
      CREATE INDEX "ix_site_daily_log_calendar"
        ON "site_daily_log" ("contract_id", "log_date", "contract_site_id")
    `);
    await queryRunner.query(`
      CREATE FUNCTION "site_daily_log_fixed"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        -- A submitted log may only become superseded, nothing else.
        IF OLD."status" = 'submitted' AND NEW."status" = 'superseded'
           AND (to_jsonb(NEW) - 'status' - 'updated_at') = (to_jsonb(OLD) - 'status' - 'updated_at') THEN
          RETURN NEW;
        END IF;
        RAISE EXCEPTION 'A submitted daily log can''t change; correct it with a new version.'
          USING ERRCODE = 'check_violation';
      END
      $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER "site_daily_log_fixed"
        BEFORE UPDATE ON "site_daily_log"
        FOR EACH ROW
        WHEN (OLD."status" IN ('submitted', 'superseded'))
        EXECUTE FUNCTION "site_daily_log_fixed"()
    `);

    // --- Its lines. -------------------------------------------------------------
    for (const [table, fk] of [
      ['site_daily_log_labour', 'FK_6ec3e730acdd145617d7e4d561b'],
      ['site_daily_log_equipment', 'FK_fed8a5a82828d7011f756352476'],
      ['site_daily_log_visitor', 'FK_0cfa4746cbf172282c026a12a88'],
    ]) {
      await queryRunner.query(`
        ALTER TABLE "${table}"
          DROP CONSTRAINT "${fk}",
          ADD COLUMN "contract_id" character varying(26) NOT NULL,
          ADD CONSTRAINT "fk_${table}_log"
            FOREIGN KEY ("site_daily_log_id") REFERENCES "site_daily_log"("id") ON DELETE CASCADE,
          ADD CONSTRAINT "fk_${table}_contract"
            FOREIGN KEY ("contract_id") REFERENCES "contract"("id") ON DELETE CASCADE
      `);
      await queryRunner.query(
        `CREATE INDEX "ix_${table}_log" ON "${table}" ("site_daily_log_id")`,
      );
    }
    await queryRunner.query(`
      ALTER TABLE "site_daily_log_labour"
        ALTER COLUMN "remarks" DROP NOT NULL,
        ADD CONSTRAINT "ck_site_daily_log_labour_values" CHECK (
          "worker_count" > 0 AND "minutes_worked" BETWEEN 0 AND 1440 AND btrim("trade") <> ''
        )
    `);
    await queryRunner.query(`
      ALTER TABLE "site_daily_log_equipment"
        ALTER COLUMN "remarks" DROP NOT NULL,
        ALTER COLUMN "equipment_tag" DROP NOT NULL,
        ADD CONSTRAINT "ck_site_daily_log_equipment_values" CHECK (
          "quantity" > 0 AND "minutes_operated" BETWEEN 0 AND 1440
          AND "minutes_idle" BETWEEN 0 AND 1440 AND btrim("equipment_name") <> ''
        )
    `);
    await queryRunner.query(`
      ALTER TABLE "site_daily_log_visitor"
        ALTER COLUMN "organization" DROP NOT NULL,
        ALTER COLUMN "purpose" DROP NOT NULL,
        ALTER COLUMN "time_in" TYPE time without time zone USING "time_in"::time,
        ALTER COLUMN "time_out" TYPE time without time zone USING "time_out"::time,
        ALTER COLUMN "time_out" DROP NOT NULL,
        ADD CONSTRAINT "ck_site_daily_log_visitor_times" CHECK (
          "time_out" IS NULL OR "time_out" >= "time_in"
        )
    `);

    // --- Attachments. -------------------------------------------------------
    await queryRunner.query(`
      CREATE TABLE "site_daily_log_attachment" (
        "id" character varying(26) NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "contract_id" character varying(26) NOT NULL,
        "site_daily_log_id" character varying(26) NOT NULL,
        "document_id" character varying(26) NOT NULL,
        "document_version_id" character varying(26) NOT NULL,
        "caption" character varying(500),
        "position" integer NOT NULL,
        CONSTRAINT "pk_site_daily_log_attachment" PRIMARY KEY ("id"),
        CONSTRAINT "uq_site_daily_log_attachment_document" UNIQUE ("site_daily_log_id", "document_id"),
        CONSTRAINT "ck_site_daily_log_attachment_position" CHECK ("position" > 0),
        CONSTRAINT "fk_site_daily_log_attachment_contract"
          FOREIGN KEY ("contract_id") REFERENCES "contract"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_site_daily_log_attachment_log"
          FOREIGN KEY ("site_daily_log_id") REFERENCES "site_daily_log"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_site_daily_log_attachment_document"
          FOREIGN KEY ("document_id") REFERENCES "document"("id") ON DELETE NO ACTION,
        CONSTRAINT "fk_site_daily_log_attachment_version"
          FOREIGN KEY ("document_version_id") REFERENCES "document_version"("id") ON DELETE NO ACTION
      )
    `);

    // --- A log's lines change only while it is a draft. -----------------------
    await queryRunner.query(`
      CREATE FUNCTION "site_daily_log_lines_fixed"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      DECLARE
        log_status text;
      BEGIN
        SELECT "status"::text INTO log_status FROM "site_daily_log"
         WHERE "id" = COALESCE(NEW."site_daily_log_id", OLD."site_daily_log_id");
        -- A log deleted with its contract takes its lines with it.
        IF log_status IS NULL OR log_status = 'draft' THEN
          RETURN COALESCE(NEW, OLD);
        END IF;
        RAISE EXCEPTION 'The lines of a submitted daily log can''t change.'
          USING ERRCODE = 'check_violation';
      END
      $$
    `);
    for (const table of [...LINE_TABLES, 'site_daily_log_attachment']) {
      await queryRunner.query(`
        CREATE TRIGGER "${table}_fixed"
          BEFORE INSERT OR UPDATE OR DELETE ON "${table}"
          FOR EACH ROW EXECUTE FUNCTION "site_daily_log_lines_fixed"()
      `);
    }
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const [{ count }] = (await queryRunner.query(
      `SELECT COUNT(*)::int AS count FROM "site_daily_log"`,
    )) as Array<{ count: number }>;
    if (Number(count) > 0) {
      throw new Error(
        `Cannot remove the daily log workflow: ${count} log(s) exist. ` +
          'They are site records; remove them deliberately before rolling back.',
      );
    }
    for (const table of [...LINE_TABLES, 'site_daily_log_attachment']) {
      await queryRunner.query(`DROP TRIGGER "${table}_fixed" ON "${table}"`);
    }
    await queryRunner.query(`DROP FUNCTION "site_daily_log_lines_fixed"()`);
    await queryRunner.query(`DROP TABLE "site_daily_log_attachment"`);
    await queryRunner.query(`
      ALTER TABLE "site_daily_log_visitor"
        DROP CONSTRAINT "ck_site_daily_log_visitor_times",
        ALTER COLUMN "time_in" TYPE TIMESTAMP WITH TIME ZONE USING ('2000-01-01'::date + "time_in"),
        ALTER COLUMN "time_out" TYPE TIMESTAMP WITH TIME ZONE USING ('2000-01-01'::date + "time_out"),
        ALTER COLUMN "time_out" SET NOT NULL,
        ALTER COLUMN "purpose" SET NOT NULL,
        ALTER COLUMN "organization" SET NOT NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "site_daily_log_equipment"
        DROP CONSTRAINT "ck_site_daily_log_equipment_values",
        ALTER COLUMN "equipment_tag" SET NOT NULL,
        ALTER COLUMN "remarks" SET NOT NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "site_daily_log_labour"
        DROP CONSTRAINT "ck_site_daily_log_labour_values",
        ALTER COLUMN "remarks" SET NOT NULL
    `);
    for (const [table, fk] of [
      ['site_daily_log_labour', 'FK_6ec3e730acdd145617d7e4d561b'],
      ['site_daily_log_equipment', 'FK_fed8a5a82828d7011f756352476'],
      ['site_daily_log_visitor', 'FK_0cfa4746cbf172282c026a12a88'],
    ]) {
      await queryRunner.query(`DROP INDEX "ix_${table}_log"`);
      await queryRunner.query(`
        ALTER TABLE "${table}"
          DROP CONSTRAINT "fk_${table}_contract",
          DROP CONSTRAINT "fk_${table}_log",
          DROP COLUMN "contract_id",
          ADD CONSTRAINT "${fk}"
            FOREIGN KEY ("site_daily_log_id") REFERENCES "site_daily_log"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
      `);
    }
    await queryRunner.query(
      `DROP TRIGGER "site_daily_log_fixed" ON "site_daily_log"`,
    );
    await queryRunner.query(`DROP FUNCTION "site_daily_log_fixed"()`);
    await queryRunner.query(`DROP INDEX "ix_site_daily_log_calendar"`);
    await queryRunner.query(`DROP INDEX "uq_site_daily_log_open_correction"`);
    await queryRunner.query(`DROP INDEX "uq_site_daily_log_day"`);
    await queryRunner.query(`
      ALTER TABLE "site_daily_log"
        DROP CONSTRAINT "fk_site_daily_log_created_by",
        DROP CONSTRAINT "fk_site_daily_log_supersedes",
        DROP CONSTRAINT "ck_site_daily_log_not_self",
        DROP CONSTRAINT "ck_site_daily_log_correction",
        DROP CONSTRAINT "ck_site_daily_log_submitted",
        DROP CONSTRAINT "ck_site_daily_log_work",
        DROP CONSTRAINT "ck_site_daily_log_temperature",
        DROP CONSTRAINT "ck_site_daily_log_minutes",
        DROP CONSTRAINT "ck_site_daily_log_version",
        DROP COLUMN "created_by_id",
        DROP COLUMN "delay_cause",
        DROP COLUMN "delay_minutes",
        DROP COLUMN "correction_reason",
        DROP COLUMN "supersedes_log_id",
        DROP COLUMN "version",
        ALTER COLUMN "submitted_by_id" SET NOT NULL,
        ALTER COLUMN "submitted_at" SET NOT NULL,
        ALTER COLUMN "issues_and_delays" SET NOT NULL,
        ALTER COLUMN "work_planned_next" SET NOT NULL,
        ALTER COLUMN "temperature_celsius" SET NOT NULL,
        ADD COLUMN "approved_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        ADD COLUMN "approved_by_id" character varying(26) NOT NULL,
        ADD COLUMN "rejection_reason" text NOT NULL,
        ADD CONSTRAINT "FK_4e6e69ae84e10e2ea360245ff86"
          FOREIGN KEY ("approved_by_id") REFERENCES "company_user"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
    await queryRunner.query(
      `ALTER TYPE "public"."site_daily_log_status_enum" RENAME TO "site_daily_log_status_enum_new"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."site_daily_log_status_enum" AS ENUM(${list(OLD_STATUSES)})`,
    );
    await queryRunner.query(`
      ALTER TABLE "site_daily_log"
        ALTER COLUMN "status" TYPE "public"."site_daily_log_status_enum"
        USING "status"::text::"public"."site_daily_log_status_enum"
    `);
    await queryRunner.query(
      `DROP TYPE "public"."site_daily_log_status_enum_new"`,
    );
  }
}
