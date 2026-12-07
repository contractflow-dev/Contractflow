import type { MigrationInterface, QueryRunner } from 'typeorm';

const MEMBER_RULES = 'contract_group_member_rules';

/**
 * Contract groups: a company's own grouping of the contracts it is party
 * to. They replace subcontracts as the way to see related contracts
 * together (docs/CONTRACT_GROUPS_IMPLEMENTATION.md, stage 1).
 *
 * - `contract_group` belongs to one company. Names are unique per company,
 *   ignoring case.
 * - `contract_group_member` puts one contract in one of that company's
 *   groups. A contract is in at most one group per company
 *   (`uq_contract_group_member_company_contract`); another party to the same
 *   contract groups it independently.
 * - The composite foreign keys keep a member row, its group and the members
 *   who acted in the same company.
 * - A trigger refuses a member row unless the company is a party to the
 *   contract.
 * - Deleting a group deletes its member rows; the contracts are untouched.
 *   Groups are not regulated records, so they are hard-deleted.
 *
 * New tables plus one index on `invoice`: no existing row is read or
 * changed, and `down` drops exactly what `up` creates.
 */
export class ContractGroups1794900000000 implements MigrationInterface {
  name = 'ContractGroups1794900000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "contract_group" (
        "id" varchar(26) NOT NULL,
        "company_id" varchar(26) NOT NULL,
        "name" varchar(120) NOT NULL,
        "description" text NULL,
        "created_by_id" varchar(26) NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_contract_group" PRIMARY KEY ("id"),
        CONSTRAINT "uq_contract_group_id_company" UNIQUE ("id", "company_id"),
        CONSTRAINT "ck_contract_group_name" CHECK (btrim("name") <> ''),
        CONSTRAINT "fk_contract_group_company"
          FOREIGN KEY ("company_id") REFERENCES "company"("id")
          ON DELETE CASCADE,
        CONSTRAINT "fk_contract_group_created_by"
          FOREIGN KEY ("created_by_id", "company_id")
          REFERENCES "company_user"("id", "company_id")
      )
    `);
    // Also serves as the company_id index.
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_contract_group_company_name"
        ON "contract_group" ("company_id", lower("name"))
    `);

    await queryRunner.query(`
      CREATE TABLE "contract_group_member" (
        "id" varchar(26) NOT NULL,
        "company_id" varchar(26) NOT NULL,
        "group_id" varchar(26) NOT NULL,
        "contract_id" varchar(26) NOT NULL,
        "added_by_id" varchar(26) NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_contract_group_member" PRIMARY KEY ("id"),
        CONSTRAINT "uq_contract_group_member_company_contract"
          UNIQUE ("company_id", "contract_id"),
        CONSTRAINT "fk_contract_group_member_group"
          FOREIGN KEY ("group_id", "company_id")
          REFERENCES "contract_group"("id", "company_id")
          ON DELETE CASCADE,
        CONSTRAINT "fk_contract_group_member_contract"
          FOREIGN KEY ("contract_id") REFERENCES "contract"("id")
          ON DELETE CASCADE,
        CONSTRAINT "fk_contract_group_member_added_by"
          FOREIGN KEY ("added_by_id", "company_id")
          REFERENCES "company_user"("id", "company_id")
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_contract_group_member_group"
        ON "contract_group_member" ("group_id")
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_contract_group_member_contract"
        ON "contract_group_member" ("contract_id")
    `);

    // Group totals find a party's invoices by issuer as well as by payer;
    // billed_to_party_id already has an index.
    await queryRunner.query(`
      CREATE INDEX "ix_invoice_issued_by_party_id"
        ON "invoice" ("issued_by_party_id")
    `);

    await queryRunner.query(`
      CREATE FUNCTION "${MEMBER_RULES}"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM "contract_party"
           WHERE "contract_id" = NEW."contract_id"
             AND "company_id" = NEW."company_id"
        ) THEN
          RAISE EXCEPTION 'A company can only group contracts it is a party to.'
            USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
      END
      $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER "${MEMBER_RULES}"
        BEFORE INSERT OR UPDATE OF "company_id", "contract_id"
        ON "contract_group_member"
        FOR EACH ROW EXECUTE FUNCTION "${MEMBER_RULES}"()
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER "${MEMBER_RULES}" ON "contract_group_member"`,
    );
    await queryRunner.query(`DROP FUNCTION "${MEMBER_RULES}"()`);
    await queryRunner.query(`DROP INDEX "ix_invoice_issued_by_party_id"`);
    await queryRunner.query(`DROP TABLE "contract_group_member"`);
    await queryRunner.query(`DROP TABLE "contract_group"`);
  }
}
