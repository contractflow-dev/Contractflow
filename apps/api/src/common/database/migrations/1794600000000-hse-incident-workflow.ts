import type { MigrationInterface, QueryRunner } from 'typeorm';

const OLD_STATUSES = ['open', 'in_progress', 'closed'];
const INCIDENT_STATUSES = [
  'reported',
  'under_investigation',
  'awaiting_closure',
  'closed',
];
const ACTION_STATUSES = ['open', 'completed', 'verified', 'cancelled'];
const list = (values: string[]) => values.map((v) => `'${v}'`).join(', ');

async function rebuildEnum(
  queryRunner: QueryRunner,
  table: string,
  type: string,
  values: string[],
) {
  await queryRunner.query(
    `ALTER TYPE "public"."${type}" RENAME TO "${type}_old"`,
  );
  await queryRunner.query(
    `CREATE TYPE "public"."${type}" AS ENUM(${list(values)})`,
  );
  await queryRunner.query(`
    ALTER TABLE "${table}"
      ALTER COLUMN "status" TYPE "public"."${type}"
      USING "status"::text::"public"."${type}"
  `);
  await queryRunner.query(`DROP TYPE "public"."${type}_old"`);
}

/**
 * HSE incidents and corrective actions (decisions of 30 November 2026):
 * HSE roles and the contract's site staff report incidents; the
 * contractor's HSE Officer or Manager investigates, records the people
 * involved and raises corrective actions; the client's HSE Manager verifies
 * the actions and closes the incident. A notifiable incident can't close
 * until its report to the authority is recorded. The people involved are
 * shown to HSE roles only.
 *
 * The tables existed since the domain schema but no API wrote them, so `up`
 * refuses if any incident, person or corrective action exists. Then:
 * - Both statuses rebuilt under their type names (the recovery planner
 *   probes them).
 * - `hse_incident`: per-contract sequence and unique reference; the
 *   reporting party; the authority's name and reference; when the
 *   investigation started and was submitted; the closure note and the last
 *   return reason. Investigation, cost, authority and closure stay null
 *   until they happen.
 * - `hse_incident_person`: several people per incident (the one-person
 *   unique constraint goes), with their contract; most details optional.
 * - `hse_corrective_action`: several per incident (the unique constraint
 *   goes); responds to an incident or an inspection finding, exactly one;
 *   who raised and completed it, the completion note (was `closure_note`),
 *   the last return reason and the cancellation.
 * - Members' foreign keys no longer cascade: these are safety records.
 * Triggers keep a closed incident, its people, and a verified or cancelled
 * action as they are.
 *
 * `down` refuses while any incident or corrective action exists.
 */
export class HseIncidentWorkflow1794600000000 implements MigrationInterface {
  name = 'HseIncidentWorkflow1794600000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of [
      'hse_incident',
      'hse_incident_person',
      'hse_corrective_action',
    ]) {
      const [{ count }] = (await queryRunner.query(
        `SELECT COUNT(*)::int AS count FROM "${table}"`,
      )) as Array<{ count: number }>;
      if (Number(count) > 0) {
        throw new Error(
          `Cannot rework ${table}: ${count} row(s) exist, although no API has written HSE incidents before. ` +
            'Review and remove them deliberately before migrating.',
        );
      }
    }

    await rebuildEnum(
      queryRunner,
      'hse_incident',
      'hse_incident_status_enum',
      INCIDENT_STATUSES,
    );
    await rebuildEnum(
      queryRunner,
      'hse_corrective_action',
      'hse_corrective_action_status_enum',
      ACTION_STATUSES,
    );

    // --- Incidents ---------------------------------------------------------------
    await queryRunner.query(`
      ALTER TABLE "hse_incident"
        DROP CONSTRAINT "FK_d681d757a95b0b3b778bab9c7c2",
        DROP CONSTRAINT "FK_4f83edf2591fb90052718f8f4d1",
        DROP CONSTRAINT "FK_8f5e22646d307b9f8365ad6ee44",
        DROP CONSTRAINT "FK_14ddff3160a6afb73752f58078b",
        ALTER COLUMN "root_cause" DROP NOT NULL,
        ALTER COLUMN "investigation_summary" DROP NOT NULL,
        ALTER COLUMN "estimated_cost_minor" DROP NOT NULL,
        ALTER COLUMN "authority_notified_at" DROP NOT NULL,
        ALTER COLUMN "investigated_by_id" DROP NOT NULL,
        ALTER COLUMN "closed_at" DROP NOT NULL,
        ALTER COLUMN "closed_by_id" DROP NOT NULL,
        ALTER COLUMN "lost_time_days" SET DEFAULT 0,
        ADD COLUMN "sequence" integer NOT NULL,
        ADD COLUMN "reported_by_party_id" character varying(26) NOT NULL,
        ADD COLUMN "authority_name" character varying(255),
        ADD COLUMN "authority_reference" character varying(100),
        ADD COLUMN "investigation_started_at" TIMESTAMP WITH TIME ZONE,
        ADD COLUMN "submitted_for_closure_at" TIMESTAMP WITH TIME ZONE,
        ADD COLUMN "closure_note" text,
        ADD COLUMN "return_reason" text,
        ADD CONSTRAINT "uq_hse_incident_reference" UNIQUE ("contract_id", "reference_number"),
        ADD CONSTRAINT "uq_hse_incident_sequence" UNIQUE ("contract_id", "sequence"),
        ADD CONSTRAINT "ck_hse_incident_numbers" CHECK (
          "sequence" > 0 AND "lost_time_days" >= 0
          AND ("estimated_cost_minor" IS NULL OR "estimated_cost_minor" >= 0)
        ),
        ADD CONSTRAINT "ck_hse_incident_reported_after" CHECK ("occurred_at" <= "reported_at"),
        ADD CONSTRAINT "ck_hse_incident_investigated" CHECK (
          "status" = 'reported'
            OR ("investigation_started_at" IS NOT NULL AND "investigated_by_id" IS NOT NULL)
        ),
        ADD CONSTRAINT "ck_hse_incident_submitted" CHECK (
          "status" NOT IN ('awaiting_closure', 'closed')
            OR ("submitted_for_closure_at" IS NOT NULL
                AND "root_cause" IS NOT NULL AND "investigation_summary" IS NOT NULL)
        ),
        ADD CONSTRAINT "ck_hse_incident_closed" CHECK (
          ("status" = 'closed') = ("closed_at" IS NOT NULL AND "closed_by_id" IS NOT NULL)
        ),
        ADD CONSTRAINT "ck_hse_incident_authority" CHECK (
          ("authority_notified_at" IS NULL) = ("authority_name" IS NULL)
          AND ("authority_notified_at" IS NULL OR "is_notifiable")
          AND ("status" <> 'closed' OR NOT "is_notifiable" OR "authority_notified_at" IS NOT NULL)
        ),
        ADD CONSTRAINT "fk_hse_incident_site"
          FOREIGN KEY ("contract_site_id") REFERENCES "contract_site"("id") ON DELETE NO ACTION,
        ADD CONSTRAINT "fk_hse_incident_reported_by_party"
          FOREIGN KEY ("reported_by_party_id") REFERENCES "contract_party"("id") ON DELETE NO ACTION,
        ADD CONSTRAINT "fk_hse_incident_reported_by"
          FOREIGN KEY ("reported_by_id") REFERENCES "company_user"("id") ON DELETE RESTRICT,
        ADD CONSTRAINT "fk_hse_incident_investigated_by"
          FOREIGN KEY ("investigated_by_id") REFERENCES "company_user"("id") ON DELETE RESTRICT,
        ADD CONSTRAINT "fk_hse_incident_closed_by"
          FOREIGN KEY ("closed_by_id") REFERENCES "company_user"("id") ON DELETE RESTRICT
    `);
    await queryRunner.query(
      `CREATE INDEX "ix_hse_incident_status" ON "hse_incident" ("contract_id", "status")`,
    );

    // --- People involved -----------------------------------------------------------
    await queryRunner.query(`
      ALTER TABLE "hse_incident_person"
        DROP CONSTRAINT "REL_b813c63ec88a0dfc7b5dd81893",
        DROP CONSTRAINT "FK_dab06212fd409b879175801cf97",
        ALTER COLUMN "company_user_id" DROP NOT NULL,
        ALTER COLUMN "employer_name" DROP NOT NULL,
        ALTER COLUMN "job_title" DROP NOT NULL,
        ALTER COLUMN "phone_number" DROP NOT NULL,
        ALTER COLUMN "injury_description" DROP NOT NULL,
        ALTER COLUMN "body_part_affected" DROP NOT NULL,
        ALTER COLUMN "treatment_given" DROP NOT NULL,
        ALTER COLUMN "statement" DROP NOT NULL,
        ADD COLUMN "contract_id" character varying(26) NOT NULL,
        ADD COLUMN "position" integer NOT NULL,
        ADD CONSTRAINT "uq_hse_incident_person_position" UNIQUE ("hse_incident_id", "position"),
        ADD CONSTRAINT "fk_hse_incident_person_contract"
          FOREIGN KEY ("contract_id") REFERENCES "contract"("id") ON DELETE CASCADE,
        ADD CONSTRAINT "fk_hse_incident_person_member"
          FOREIGN KEY ("company_user_id") REFERENCES "company_user"("id") ON DELETE SET NULL
    `);

    // --- Corrective actions ----------------------------------------------------------
    await queryRunner.query(`
      ALTER TABLE "hse_corrective_action"
        DROP CONSTRAINT "REL_e87948b2c97f9a28fa02d84fe4",
        DROP CONSTRAINT "FK_c8f63900ced21fde722cf6f5f8f",
        DROP CONSTRAINT "FK_58c5377725925b4436f99aebe71",
        ALTER COLUMN "hse_incident_id" DROP NOT NULL,
        ALTER COLUMN "hse_inspection_finding_id" DROP NOT NULL,
        ALTER COLUMN "completed_at" DROP NOT NULL,
        ALTER COLUMN "verified_at" DROP NOT NULL,
        ALTER COLUMN "verified_by_id" DROP NOT NULL,
        ALTER COLUMN "closure_note" DROP NOT NULL
    `);
    await queryRunner.query(
      `ALTER TABLE "hse_corrective_action" RENAME COLUMN "closure_note" TO "completion_note"`,
    );
    await queryRunner.query(`
      ALTER TABLE "hse_corrective_action"
        ADD COLUMN "created_by_id" character varying(26) NOT NULL,
        ADD COLUMN "completed_by_id" character varying(26),
        ADD COLUMN "return_reason" text,
        ADD COLUMN "cancelled_at" TIMESTAMP WITH TIME ZONE,
        ADD COLUMN "cancelled_by_id" character varying(26),
        ADD COLUMN "cancellation_reason" text,
        ADD CONSTRAINT "ck_hse_corrective_action_source" CHECK (
          ("hse_incident_id" IS NULL) <> ("hse_inspection_finding_id" IS NULL)
        ),
        ADD CONSTRAINT "ck_hse_corrective_action_completed" CHECK (
          ("status" IN ('completed', 'verified'))
            = ("completed_at" IS NOT NULL AND "completed_by_id" IS NOT NULL AND "completion_note" IS NOT NULL)
        ),
        ADD CONSTRAINT "ck_hse_corrective_action_verified" CHECK (
          ("status" = 'verified') = ("verified_at" IS NOT NULL AND "verified_by_id" IS NOT NULL)
        ),
        ADD CONSTRAINT "ck_hse_corrective_action_cancelled" CHECK (
          ("status" = 'cancelled')
            = ("cancelled_at" IS NOT NULL AND "cancelled_by_id" IS NOT NULL AND "cancellation_reason" IS NOT NULL)
        ),
        ADD CONSTRAINT "fk_hse_corrective_action_assignee"
          FOREIGN KEY ("assigned_to_company_user_id") REFERENCES "company_user"("id") ON DELETE RESTRICT,
        ADD CONSTRAINT "fk_hse_corrective_action_created_by"
          FOREIGN KEY ("created_by_id") REFERENCES "company_user"("id") ON DELETE RESTRICT,
        ADD CONSTRAINT "fk_hse_corrective_action_completed_by"
          FOREIGN KEY ("completed_by_id") REFERENCES "company_user"("id") ON DELETE RESTRICT,
        ADD CONSTRAINT "fk_hse_corrective_action_verified_by"
          FOREIGN KEY ("verified_by_id") REFERENCES "company_user"("id") ON DELETE RESTRICT,
        ADD CONSTRAINT "fk_hse_corrective_action_cancelled_by"
          FOREIGN KEY ("cancelled_by_id") REFERENCES "company_user"("id") ON DELETE RESTRICT
    `);
    await queryRunner.query(
      `CREATE INDEX "ix_hse_corrective_action_status" ON "hse_corrective_action" ("contract_id", "status")`,
    );
    await queryRunner.query(
      `CREATE INDEX "ix_hse_corrective_action_incident" ON "hse_corrective_action" ("hse_incident_id")`,
    );

    // --- What a decision fixes ----------------------------------------------------
    await queryRunner.query(`
      CREATE FUNCTION "hse_incident_closed"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'A closed incident can''t change.'
          USING ERRCODE = 'check_violation';
      END
      $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER "hse_incident_closed"
        BEFORE UPDATE ON "hse_incident"
        FOR EACH ROW
        WHEN (OLD."status" = 'closed')
        EXECUTE FUNCTION "hse_incident_closed"()
    `);
    await queryRunner.query(`
      CREATE FUNCTION "hse_incident_person_fixed"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      DECLARE
        incident_status text;
      BEGIN
        SELECT "status"::text INTO incident_status FROM "hse_incident"
         WHERE "id" = COALESCE(NEW."hse_incident_id", OLD."hse_incident_id");
        IF incident_status IS NULL OR incident_status <> 'closed' THEN
          RETURN COALESCE(NEW, OLD);
        END IF;
        RAISE EXCEPTION 'The people involved in a closed incident can''t change.'
          USING ERRCODE = 'check_violation';
      END
      $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER "hse_incident_person_fixed"
        BEFORE INSERT OR UPDATE OR DELETE ON "hse_incident_person"
        FOR EACH ROW EXECUTE FUNCTION "hse_incident_person_fixed"()
    `);
    await queryRunner.query(`
      CREATE FUNCTION "hse_corrective_action_decided"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'A verified or cancelled corrective action can''t change.'
          USING ERRCODE = 'check_violation';
      END
      $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER "hse_corrective_action_decided"
        BEFORE UPDATE ON "hse_corrective_action"
        FOR EACH ROW
        WHEN (OLD."status" IN ('verified', 'cancelled'))
        EXECUTE FUNCTION "hse_corrective_action_decided"()
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of ['hse_incident', 'hse_corrective_action']) {
      const [{ count }] = (await queryRunner.query(
        `SELECT COUNT(*)::int AS count FROM "${table}"`,
      )) as Array<{ count: number }>;
      if (Number(count) > 0) {
        throw new Error(
          `Cannot remove the HSE incident workflow: ${count} row(s) exist in ${table}. ` +
            'They are safety records; remove them deliberately before rolling back.',
        );
      }
    }
    await queryRunner.query(
      `DROP TRIGGER "hse_corrective_action_decided" ON "hse_corrective_action"`,
    );
    await queryRunner.query(`DROP FUNCTION "hse_corrective_action_decided"()`);
    await queryRunner.query(
      `DROP TRIGGER "hse_incident_person_fixed" ON "hse_incident_person"`,
    );
    await queryRunner.query(`DROP FUNCTION "hse_incident_person_fixed"()`);
    await queryRunner.query(
      `DROP TRIGGER "hse_incident_closed" ON "hse_incident"`,
    );
    await queryRunner.query(`DROP FUNCTION "hse_incident_closed"()`);

    await queryRunner.query(`DROP INDEX "ix_hse_corrective_action_incident"`);
    await queryRunner.query(`DROP INDEX "ix_hse_corrective_action_status"`);
    await queryRunner.query(`
      ALTER TABLE "hse_corrective_action"
        DROP CONSTRAINT "fk_hse_corrective_action_cancelled_by",
        DROP CONSTRAINT "fk_hse_corrective_action_verified_by",
        DROP CONSTRAINT "fk_hse_corrective_action_completed_by",
        DROP CONSTRAINT "fk_hse_corrective_action_created_by",
        DROP CONSTRAINT "fk_hse_corrective_action_assignee",
        DROP CONSTRAINT "ck_hse_corrective_action_cancelled",
        DROP CONSTRAINT "ck_hse_corrective_action_verified",
        DROP CONSTRAINT "ck_hse_corrective_action_completed",
        DROP CONSTRAINT "ck_hse_corrective_action_source",
        DROP COLUMN "cancellation_reason",
        DROP COLUMN "cancelled_by_id",
        DROP COLUMN "cancelled_at",
        DROP COLUMN "return_reason",
        DROP COLUMN "completed_by_id",
        DROP COLUMN "created_by_id"
    `);
    await queryRunner.query(
      `ALTER TABLE "hse_corrective_action" RENAME COLUMN "completion_note" TO "closure_note"`,
    );
    await queryRunner.query(`
      ALTER TABLE "hse_corrective_action"
        ALTER COLUMN "closure_note" SET NOT NULL,
        ALTER COLUMN "verified_by_id" SET NOT NULL,
        ALTER COLUMN "verified_at" SET NOT NULL,
        ALTER COLUMN "completed_at" SET NOT NULL,
        ALTER COLUMN "hse_inspection_finding_id" SET NOT NULL,
        ALTER COLUMN "hse_incident_id" SET NOT NULL,
        ADD CONSTRAINT "REL_e87948b2c97f9a28fa02d84fe4" UNIQUE ("hse_incident_id"),
        ADD CONSTRAINT "FK_c8f63900ced21fde722cf6f5f8f"
          FOREIGN KEY ("assigned_to_company_user_id") REFERENCES "company_user"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        ADD CONSTRAINT "FK_58c5377725925b4436f99aebe71"
          FOREIGN KEY ("verified_by_id") REFERENCES "company_user"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);

    await queryRunner.query(`DELETE FROM "hse_incident_person"`);
    await queryRunner.query(`
      ALTER TABLE "hse_incident_person"
        DROP CONSTRAINT "fk_hse_incident_person_member",
        DROP CONSTRAINT "fk_hse_incident_person_contract",
        DROP CONSTRAINT "uq_hse_incident_person_position",
        DROP COLUMN "position",
        DROP COLUMN "contract_id",
        ALTER COLUMN "statement" SET NOT NULL,
        ALTER COLUMN "treatment_given" SET NOT NULL,
        ALTER COLUMN "body_part_affected" SET NOT NULL,
        ALTER COLUMN "injury_description" SET NOT NULL,
        ALTER COLUMN "phone_number" SET NOT NULL,
        ALTER COLUMN "job_title" SET NOT NULL,
        ALTER COLUMN "employer_name" SET NOT NULL,
        ALTER COLUMN "company_user_id" SET NOT NULL,
        ADD CONSTRAINT "REL_b813c63ec88a0dfc7b5dd81893" UNIQUE ("hse_incident_id"),
        ADD CONSTRAINT "FK_dab06212fd409b879175801cf97"
          FOREIGN KEY ("company_user_id") REFERENCES "company_user"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);

    await queryRunner.query(`DROP INDEX "ix_hse_incident_status"`);
    await queryRunner.query(`
      ALTER TABLE "hse_incident"
        DROP CONSTRAINT "fk_hse_incident_closed_by",
        DROP CONSTRAINT "fk_hse_incident_investigated_by",
        DROP CONSTRAINT "fk_hse_incident_reported_by",
        DROP CONSTRAINT "fk_hse_incident_reported_by_party",
        DROP CONSTRAINT "fk_hse_incident_site",
        DROP CONSTRAINT "ck_hse_incident_authority",
        DROP CONSTRAINT "ck_hse_incident_closed",
        DROP CONSTRAINT "ck_hse_incident_submitted",
        DROP CONSTRAINT "ck_hse_incident_investigated",
        DROP CONSTRAINT "ck_hse_incident_reported_after",
        DROP CONSTRAINT "ck_hse_incident_numbers",
        DROP CONSTRAINT "uq_hse_incident_sequence",
        DROP CONSTRAINT "uq_hse_incident_reference",
        DROP COLUMN "return_reason",
        DROP COLUMN "closure_note",
        DROP COLUMN "submitted_for_closure_at",
        DROP COLUMN "investigation_started_at",
        DROP COLUMN "authority_reference",
        DROP COLUMN "authority_name",
        DROP COLUMN "reported_by_party_id",
        DROP COLUMN "sequence",
        ALTER COLUMN "lost_time_days" DROP DEFAULT,
        ALTER COLUMN "closed_by_id" SET NOT NULL,
        ALTER COLUMN "closed_at" SET NOT NULL,
        ALTER COLUMN "investigated_by_id" SET NOT NULL,
        ALTER COLUMN "authority_notified_at" SET NOT NULL,
        ALTER COLUMN "estimated_cost_minor" SET NOT NULL,
        ALTER COLUMN "investigation_summary" SET NOT NULL,
        ALTER COLUMN "root_cause" SET NOT NULL,
        ADD CONSTRAINT "FK_d681d757a95b0b3b778bab9c7c2"
          FOREIGN KEY ("contract_site_id") REFERENCES "contract_site"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        ADD CONSTRAINT "FK_4f83edf2591fb90052718f8f4d1"
          FOREIGN KEY ("reported_by_id") REFERENCES "company_user"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        ADD CONSTRAINT "FK_8f5e22646d307b9f8365ad6ee44"
          FOREIGN KEY ("investigated_by_id") REFERENCES "company_user"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        ADD CONSTRAINT "FK_14ddff3160a6afb73752f58078b"
          FOREIGN KEY ("closed_by_id") REFERENCES "company_user"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);

    await rebuildEnum(
      queryRunner,
      'hse_corrective_action',
      'hse_corrective_action_status_enum',
      OLD_STATUSES,
    );
    await rebuildEnum(
      queryRunner,
      'hse_incident',
      'hse_incident_status_enum',
      OLD_STATUSES,
    );
  }
}
