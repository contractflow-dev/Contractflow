import type { MigrationInterface, QueryRunner } from 'typeorm';

const PARENT_FK = 'FK_f47cfaeabefd9d42a9aae56a488';
const NOT_OWN_PARENT = 'ck_contract_not_own_parent';
const PARENT_RULES = 'contract_parent_rules';
const PARENT_INDEX = 'ix_contract_parent_contract_id';
const BACKFILL = 'contract_group_subcontract_backfill';

/**
 * Removes what was left of subcontracts (docs/CONTRACT_GROUPS_IMPLEMENTATION.md,
 * stage 3). SubcontractsToGroups1795000000000 already put every main
 * contract and its subcontracts in a contract group, so this drops:
 *
 * - `contract.parent_contract_id`, with its foreign key, index, CHECK and
 *   the `contract_parent_rules` trigger;
 * - `contract_group_subcontract_backfill`, the list of groups that migration
 *   created. The groups themselves stay.
 *
 * Roll-forward only for the data: `down` puts the column and its rules back
 * so the earlier migrations can be reverted, but the old parent links are
 * gone. The contract groups carry those relationships now.
 */
export class DropParentContract1795100000000 implements MigrationInterface {
  name = 'DropParentContract1795100000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "${BACKFILL}"`);
    await queryRunner.query(`DROP TRIGGER "${PARENT_RULES}" ON "contract"`);
    await queryRunner.query(`DROP FUNCTION "${PARENT_RULES}"()`);
    await queryRunner.query(
      `ALTER TABLE "contract" DROP CONSTRAINT "${NOT_OWN_PARENT}"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contract" DROP CONSTRAINT "${PARENT_FK}"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "${PARENT_INDEX}"`);
    await queryRunner.query(
      `ALTER TABLE "contract" DROP COLUMN "parent_contract_id"`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // The structure only: every contract comes back without a parent.
    await queryRunner.query(
      `ALTER TABLE "contract" ADD COLUMN "parent_contract_id" varchar(26) NULL`,
    );
    await queryRunner.query(`
      ALTER TABLE "contract" ADD CONSTRAINT "${PARENT_FK}"
        FOREIGN KEY ("parent_contract_id") REFERENCES "contract"("id")
        ON DELETE RESTRICT ON UPDATE NO ACTION
    `);
    await queryRunner.query(`
      ALTER TABLE "contract" ADD CONSTRAINT "${NOT_OWN_PARENT}"
        CHECK ("parent_contract_id" IS NULL OR "parent_contract_id" <> "id")
    `);
    await queryRunner.query(
      `CREATE INDEX "${PARENT_INDEX}" ON "contract" ("parent_contract_id")`,
    );
    // As in SubcontractParentRules1794000000002.
    await queryRunner.query(`
      CREATE FUNCTION "${PARENT_RULES}"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'UPDATE'
           AND NEW."parent_contract_id" IS DISTINCT FROM OLD."parent_contract_id" THEN
          RAISE EXCEPTION 'A contract''s parent contract cannot be changed.'
            USING ERRCODE = 'check_violation';
        END IF;
        IF NEW."parent_contract_id" IS NOT NULL AND EXISTS (
          SELECT 1 FROM "contract"
           WHERE "id" = NEW."parent_contract_id"
             AND "parent_contract_id" IS NOT NULL
        ) THEN
          RAISE EXCEPTION 'A subcontract''s parent must be a main contract.'
            USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
      END
      $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER "${PARENT_RULES}"
        BEFORE INSERT OR UPDATE OF "parent_contract_id" ON "contract"
        FOR EACH ROW EXECUTE FUNCTION "${PARENT_RULES}"()
    `);
    // Empty: the groups it listed are ordinary groups now, so reverting
    // SubcontractsToGroups1795000000000 keeps them.
    await queryRunner.query(`
      CREATE TABLE "${BACKFILL}" (
        "group_id" varchar(26) NOT NULL,
        CONSTRAINT "pk_${BACKFILL}" PRIMARY KEY ("group_id"),
        CONSTRAINT "fk_${BACKFILL}_group"
          FOREIGN KEY ("group_id") REFERENCES "contract_group"("id")
          ON DELETE CASCADE
      )
    `);
  }
}
