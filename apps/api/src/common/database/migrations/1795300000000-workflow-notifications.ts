import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Workflow notifications, phase 1 (in the app).
 *
 * The old `notification` table was never written or read, and its shape
 * couldn't hold one (`sent_at` and `read_at` required, no company). It is
 * rebuilt:
 *
 * - `notification`: one per recipient and activity entry. It belongs to the
 *   recipient's company and membership (composite foreign key, so the two
 *   always agree), names its contract and the activity entry that caused it,
 *   and is unique per (activity entry, recipient), so it is never made twice.
 * - `notification_processed`: the activity entries already turned into
 *   notifications. Kept per entry rather than as a cursor, because
 *   transactions commit out of order.
 * - `notification_worker_state`: when notifications started. Only activity
 *   from then on is notified, so nothing older is announced on deploy.
 * - An index on `activity_log.occurred_at`, for the worker's scan.
 *
 * It refuses if the old table holds any row, so nothing is lost. `down`
 * restores the old table, empty.
 */
export class WorkflowNotifications1795300000000 implements MigrationInterface {
  name = 'WorkflowNotifications1795300000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const [{ count }] = (await queryRunner.query(
      `SELECT COUNT(*)::int AS count FROM "notification"`,
    )) as Array<{ count: number }>;
    if (Number(count) > 0) {
      throw new Error(
        `Cannot rebuild the notification table: it holds ${count} row(s). Resolve them deliberately before migrating.`,
      );
    }

    await queryRunner.query(`DROP TABLE "notification"`);
    await queryRunner.query(`DROP TYPE "notification_channel_enum"`);
    await queryRunner.query(`DROP TYPE "notification_status_enum"`);

    await queryRunner.query(`
      CREATE TABLE "notification" (
        "id" varchar(26) NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "company_id" varchar(26) NOT NULL,
        "recipient_company_user_id" varchar(26) NOT NULL,
        "contract_id" varchar(26) NOT NULL,
        "contract_reference" varchar(40) NOT NULL,
        "source_activity_id" varchar(26) NOT NULL,
        "action" varchar(100) NOT NULL,
        "title" varchar(255) NOT NULL,
        "body" varchar(600) NOT NULL,
        "needs_action" boolean NOT NULL,
        "subject" jsonb NULL,
        "read_at" timestamptz NULL,
        CONSTRAINT "pk_notification" PRIMARY KEY ("id"),
        CONSTRAINT "uq_notification_activity_recipient"
          UNIQUE ("source_activity_id", "recipient_company_user_id"),
        CONSTRAINT "fk_notification_company"
          FOREIGN KEY ("company_id") REFERENCES "company"("id")
          ON DELETE CASCADE,
        CONSTRAINT "fk_notification_recipient"
          FOREIGN KEY ("recipient_company_user_id", "company_id")
          REFERENCES "company_user"("id", "company_id")
          ON DELETE CASCADE,
        CONSTRAINT "fk_notification_contract"
          FOREIGN KEY ("contract_id") REFERENCES "contract"("id")
          ON DELETE CASCADE,
        CONSTRAINT "fk_notification_activity"
          FOREIGN KEY ("source_activity_id") REFERENCES "activity_log"("id")
          ON DELETE CASCADE
      )
    `);
    // The bell and the list: a member's notifications, newest first, and
    // their unread ones.
    await queryRunner.query(`
      CREATE INDEX "ix_notification_recipient"
        ON "notification" ("recipient_company_user_id", "created_at" DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX "ix_notification_recipient_unread"
        ON "notification" ("recipient_company_user_id")
        WHERE "read_at" IS NULL
    `);
    await queryRunner.query(`
      CREATE INDEX "ix_notification_company" ON "notification" ("company_id")
    `);
    await queryRunner.query(`
      CREATE INDEX "ix_notification_contract" ON "notification" ("contract_id")
    `);

    await queryRunner.query(`
      CREATE TABLE "notification_processed" (
        "activity_id" varchar(26) NOT NULL,
        "processed_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_notification_processed" PRIMARY KEY ("activity_id"),
        CONSTRAINT "fk_notification_processed_activity"
          FOREIGN KEY ("activity_id") REFERENCES "activity_log"("id")
          ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "notification_worker_state" (
        "id" smallint NOT NULL,
        "started_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_notification_worker_state" PRIMARY KEY ("id"),
        CONSTRAINT "ck_notification_worker_state_one" CHECK ("id" = 1)
      )
    `);
    await queryRunner.query(
      `INSERT INTO "notification_worker_state" ("id") VALUES (1)`,
    );

    await queryRunner.query(`
      CREATE INDEX "ix_activity_log_occurred"
        ON "activity_log" ("occurred_at")
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "ix_activity_log_occurred"`);
    await queryRunner.query(`DROP TABLE "notification_worker_state"`);
    await queryRunner.query(`DROP TABLE "notification_processed"`);
    await queryRunner.query(`DROP TABLE "notification"`);
    // The old, unused table, as UlidEntityReferences1794000000000 left it.
    await queryRunner.query(
      `CREATE TYPE "notification_channel_enum" AS ENUM('push', 'sms', 'email')`,
    );
    await queryRunner.query(
      `CREATE TYPE "notification_status_enum" AS ENUM('sent', 'delivered', 'pending', 'failed', 'read')`,
    );
    await queryRunner.query(`
      CREATE TABLE "notification" (
        "id" varchar(26) NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "recipient_user_id" varchar(26) NOT NULL,
        "contract_id" varchar(26) NOT NULL,
        "notification_type" varchar(100) NOT NULL,
        "title" varchar(255) NOT NULL,
        "body" text NOT NULL,
        "entity_type" varchar(60) NOT NULL,
        "entity_id" varchar(26) NOT NULL,
        "channel" "notification_channel_enum" NOT NULL,
        "status" "notification_status_enum" NOT NULL DEFAULT 'pending',
        "sent_at" timestamptz NOT NULL,
        "read_at" timestamptz NOT NULL,
        CONSTRAINT "PK_705b6c7cdf9b2c2ff7ac7872cb7" PRIMARY KEY ("id"),
        CONSTRAINT "ck_notification_entity_id_ulid"
          CHECK ("entity_id" ~* '^[0-7][0-9A-HJKMNP-TV-Z]{25}$'),
        CONSTRAINT "FK_7d7f411e854516f615ba846c6a4"
          FOREIGN KEY ("recipient_user_id") REFERENCES "app_user"("id")
          ON DELETE CASCADE,
        CONSTRAINT "FK_f9cd0107e86bcd1d22a4ed7125b"
          FOREIGN KEY ("contract_id") REFERENCES "contract"("id")
          ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "ix_notification_contract_id" ON "notification" ("contract_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "ix_notification_recipient_user_id" ON "notification" ("recipient_user_id")`,
    );
  }
}
