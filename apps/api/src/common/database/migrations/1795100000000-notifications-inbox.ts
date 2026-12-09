import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Turns `notification` into a per-person inbox generated from
 * `activity_log` (docs/NOTIFICATIONS_IMPLEMENTATION.md, Stage 1).
 *
 * - Each row is one person's notice of one activity entry, in the company
 *   they were notified as. `activity_log_id` and `recipient_user_id` are
 *   unique together, so the dispatcher can re-read an entry safely.
 * - `read_at` is null until the person reads it. The delivery columns
 *   (`notification_type`, `channel`, `status`, `sent_at`) go: email
 *   deliveries get their own table later. Their enum types stay: the
 *   migration recovery planner checks that CreateDomainSchema's types exist,
 *   and an unused type costs nothing.
 * - `notification_dispatch_state` holds the dispatcher's cursor: the last
 *   `activity_log.id` it has processed. It starts at the newest entry, so
 *   nothing that happened before this migration notifies anyone.
 *
 * Nothing has ever written `notification`, so the migration refuses if it
 * finds rows rather than guess their company or entry. `down` restores the
 * earlier columns and refuses if any notification exists, since an inbox row
 * has no channel or send time to go back to.
 */
export class NotificationsInbox1795100000000 implements MigrationInterface {
  name = 'NotificationsInbox1795100000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await refuseRows(queryRunner, 'reshape it into an inbox');

    await queryRunner.query(`
      ALTER TABLE "notification"
        DROP COLUMN "notification_type",
        DROP COLUMN "channel",
        DROP COLUMN "status",
        DROP COLUMN "sent_at",
        ADD COLUMN "company_id" varchar(26) NOT NULL,
        ADD COLUMN "activity_log_id" varchar(26) NOT NULL,
        ADD COLUMN "action" varchar(100) NOT NULL,
        ADD COLUMN "workspace" varchar(20) NULL,
        ALTER COLUMN "read_at" DROP NOT NULL,
        ADD CONSTRAINT "fk_notification_company"
          FOREIGN KEY ("company_id") REFERENCES "company"("id")
          ON DELETE CASCADE,
        ADD CONSTRAINT "fk_notification_activity_log"
          FOREIGN KEY ("activity_log_id") REFERENCES "activity_log"("id")
          ON DELETE CASCADE,
        ADD CONSTRAINT "uq_notification_activity_log_recipient"
          UNIQUE ("activity_log_id", "recipient_user_id"),
        ADD CONSTRAINT "ck_notification_workspace"
          CHECK ("workspace" IS NULL OR "workspace" IN ('project', 'hse', 'finance')),
        ADD CONSTRAINT "ck_notification_title"
          CHECK (btrim("title") <> '')
    `);

    // The inbox page and the unread count, newest first.
    await queryRunner.query(`
      CREATE INDEX "ix_notification_recipient_company_created"
        ON "notification" ("recipient_user_id", "company_id", "created_at" DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX "ix_notification_recipient_company_unread"
        ON "notification" ("recipient_user_id", "company_id")
        WHERE "read_at" IS NULL
    `);
    await queryRunner.query(`
      CREATE INDEX "ix_notification_company_id" ON "notification" ("company_id")
    `);
    // Retention deletes by age.
    await queryRunner.query(`
      CREATE INDEX "ix_notification_created_at" ON "notification" ("created_at")
    `);

    await queryRunner.query(`
      CREATE TABLE "notification_dispatch_state" (
        "id" smallint NOT NULL,
        "last_activity_log_id" varchar(36) NULL,
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_notification_dispatch_state" PRIMARY KEY ("id"),
        CONSTRAINT "ck_notification_dispatch_state_single" CHECK ("id" = 1)
      )
    `);
    await queryRunner.query(`
      INSERT INTO "notification_dispatch_state" ("id", "last_activity_log_id")
      SELECT 1, MAX("id") FROM "activity_log"
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await refuseRows(queryRunner, 'restore the delivery columns');

    await queryRunner.query('DROP TABLE "notification_dispatch_state"');
    await queryRunner.query('DROP INDEX "ix_notification_created_at"');
    await queryRunner.query('DROP INDEX "ix_notification_company_id"');
    await queryRunner.query(
      'DROP INDEX "ix_notification_recipient_company_unread"',
    );
    await queryRunner.query(
      'DROP INDEX "ix_notification_recipient_company_created"',
    );
    await queryRunner.query(`
      ALTER TABLE "notification"
        DROP CONSTRAINT "ck_notification_title",
        DROP CONSTRAINT "ck_notification_workspace",
        DROP CONSTRAINT "uq_notification_activity_log_recipient",
        DROP CONSTRAINT "fk_notification_activity_log",
        DROP CONSTRAINT "fk_notification_company",
        DROP COLUMN "workspace",
        DROP COLUMN "action",
        DROP COLUMN "activity_log_id",
        DROP COLUMN "company_id",
        ADD COLUMN "notification_type" varchar(100) NOT NULL,
        ADD COLUMN "channel" "public"."notification_channel_enum" NOT NULL,
        ADD COLUMN "status" "public"."notification_status_enum" NOT NULL DEFAULT 'pending',
        ADD COLUMN "sent_at" timestamptz NOT NULL,
        ALTER COLUMN "read_at" SET NOT NULL
    `);
  }
}

async function refuseRows(
  queryRunner: QueryRunner,
  purpose: string,
): Promise<void> {
  const [{ rows }] = (await queryRunner.query(
    'SELECT COUNT(*)::int AS rows FROM "notification"',
  )) as Array<{ rows: number }>;
  if (Number(rows) > 0) {
    throw new Error(
      `Cannot ${purpose}: "notification" holds ${rows} row(s). Nothing ` +
        'should have written it; review them before migrating.',
    );
  }
}
