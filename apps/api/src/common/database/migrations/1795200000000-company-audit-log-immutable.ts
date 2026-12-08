import type { MigrationInterface, QueryRunner } from 'typeorm';

const RULES = 'company_audit_log_immutable';

/**
 * Makes the company audit trail append-only in the database, as the
 * engineering rules ask for history records. Until now only the repository
 * refused changes, and writers on other transactions didn't go through it.
 *
 * Refused: any direct UPDATE or DELETE. Allowed, because the table's own
 * foreign keys do them:
 * - clearing `actor_company_user_id` when that membership row is deleted
 *   (ON DELETE SET NULL), changing nothing else;
 * - deleting entries with their company (ON DELETE CASCADE), which runs
 *   from the foreign key's own trigger, so `pg_trigger_depth()` is above 1.
 *
 * No data changes; `down` drops the trigger and function.
 */
export class CompanyAuditLogImmutable1795200000000 implements MigrationInterface {
  name = 'CompanyAuditLogImmutable1795200000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE FUNCTION "${RULES}"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          IF pg_trigger_depth() > 1 THEN
            RETURN OLD;
          END IF;
        ELSIF OLD."actor_company_user_id" IS NOT NULL
          AND NEW."actor_company_user_id" IS NULL
          AND (NEW."id", NEW."created_at", NEW."company_id",
               NEW."actor_user_id", NEW."action", NEW."entity_type",
               NEW."entity_id", NEW."summary", NEW."changes",
               NEW."occurred_at")
            IS NOT DISTINCT FROM
              (OLD."id", OLD."created_at", OLD."company_id",
               OLD."actor_user_id", OLD."action", OLD."entity_type",
               OLD."entity_id", OLD."summary", OLD."changes",
               OLD."occurred_at") THEN
          RETURN NEW;
        END IF;
        RAISE EXCEPTION 'The company audit trail can''t be changed.'
          USING ERRCODE = 'check_violation';
      END
      $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER "${RULES}"
        BEFORE UPDATE OR DELETE ON "company_audit_log"
        FOR EACH ROW EXECUTE FUNCTION "${RULES}"()
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TRIGGER "${RULES}" ON "company_audit_log"`);
    await queryRunner.query(`DROP FUNCTION "${RULES}"()`);
  }
}
