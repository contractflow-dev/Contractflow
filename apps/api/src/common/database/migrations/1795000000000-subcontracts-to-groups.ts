import type { MigrationInterface, QueryRunner } from 'typeorm';
import { ulid } from 'ulid';

const BACKFILL = 'contract_group_subcontract_backfill';
const PARTY_RULES = 'contract_party_rules';
/** contract_group.name is varchar(120). */
const NAME_LIMIT = 120;

interface Family {
  main_id: string;
  reference_number: string;
  title: string;
  company_id: string;
  created_by_id: string;
  contract_ids: string[];
}

/**
 * Retires subcontracts (docs/CONTRACT_GROUPS_IMPLEMENTATION.md, stage 2).
 *
 * - Each main contract that has subcontracts, archived ones included, gets
 *   one contract group owned by its main contractor (its AWARDED party),
 *   holding the main contract and every subcontract. The group is named
 *   after the main contract and recorded by one of that company's members:
 *   its longest-serving active Company Administrator, else its
 *   longest-serving member. So the link survives once
 *   `parent_contract_id` is dropped (stage 3).
 * - The trigger `contract_party_rules` is dropped. It kept the main
 *   contract's client off a subcontract; former subcontracts are ordinary
 *   contracts now. The one-party-per-company and one-awarded-party rules
 *   stay.
 *
 * `parent_contract_id` keeps its values, and its own trigger, until stage 3.
 *
 * It refuses, changing nothing, and reports how many, if a main contract
 * has no main contractor, a subcontract doesn't have the main contractor
 * as a party, the main contractor has no members, one of the contracts is
 * already in one of its groups, or one of its groups already has the name.
 *
 * `down` deletes only the groups this created (listed in
 * `contract_group_subcontract_backfill`) and restores the trigger.
 */
export class SubcontractsToGroups1795000000000 implements MigrationInterface {
  name = 'SubcontractsToGroups1795000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const families = (await queryRunner.query(`
      SELECT main."id" AS main_id,
             main."reference_number",
             main."title",
             builder."company_id",
             (SELECT cu."id" FROM "company_user" cu
               WHERE cu."company_id" = builder."company_id"
               ORDER BY (cu."status" = 'active'
                         AND cu."company_role" = 'Company Administrator') DESC,
                        (cu."status" = 'active') DESC,
                        cu."joined_at", cu."id"
               LIMIT 1) AS created_by_id,
             ARRAY[main."id"] || ARRAY(
               SELECT sub."id" FROM "contract" sub
                WHERE sub."parent_contract_id" = main."id"
                ORDER BY sub."reference_number", sub."id"
             ) AS contract_ids
        FROM "contract" main
        LEFT JOIN "contract_party" builder
          ON builder."contract_id" = main."id"
         AND builder."party_type" = 'awarded'
       WHERE EXISTS (SELECT 1 FROM "contract" sub
                      WHERE sub."parent_contract_id" = main."id")
       ORDER BY main."reference_number", main."id"
    `)) as Family[];

    const names = new Map(
      families.map((family) => [family.main_id, groupName(family)]),
    );
    const problems = await this.findProblems(queryRunner, families, names);
    if (problems.length > 0) {
      throw new Error(
        'Cannot turn subcontracts into contract groups: ' +
          problems.join(', ') +
          '. Resolve them deliberately before migrating.',
      );
    }

    await queryRunner.query(`
      CREATE TABLE "${BACKFILL}" (
        "group_id" varchar(26) NOT NULL,
        CONSTRAINT "pk_${BACKFILL}" PRIMARY KEY ("group_id"),
        CONSTRAINT "fk_${BACKFILL}_group"
          FOREIGN KEY ("group_id") REFERENCES "contract_group"("id")
          ON DELETE CASCADE
      )
    `);
    for (const family of families) {
      const groupId = ulid();
      await queryRunner.query(
        `INSERT INTO "contract_group"
           ("id", "company_id", "name", "description", "created_by_id")
         VALUES ($1, $2, $3, $4, $5)`,
        [
          groupId,
          family.company_id,
          names.get(family.main_id),
          `${family.reference_number} and its former subcontracts, grouped when subcontracts were retired.`,
          family.created_by_id,
        ],
      );
      await queryRunner.query(`INSERT INTO "${BACKFILL}" VALUES ($1)`, [
        groupId,
      ]);
      for (const contractId of family.contract_ids) {
        await queryRunner.query(
          `INSERT INTO "contract_group_member"
             ("id", "company_id", "group_id", "contract_id", "added_by_id")
           VALUES ($1, $2, $3, $4, $5)`,
          [
            ulid(),
            family.company_id,
            groupId,
            contractId,
            family.created_by_id,
          ],
        );
      }
    }

    await queryRunner.query(
      `DROP TRIGGER "${PARTY_RULES}" ON "contract_party"`,
    );
    await queryRunner.query(`DROP FUNCTION "${PARTY_RULES}"()`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // The same rules as ContractPartyRules1794000000003. Rows added while
    // they were off are not re-checked.
    await queryRunner.query(`
      CREATE FUNCTION "${PARTY_RULES}"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      DECLARE
        main_contract_id character varying(26);
      BEGIN
        SELECT "parent_contract_id" INTO main_contract_id
          FROM "contract" WHERE "id" = NEW."contract_id";
        IF main_contract_id IS NULL THEN
          RETURN NEW;
        END IF;
        IF NEW."party_type" = 'awarding' AND NOT EXISTS (
          SELECT 1 FROM "contract_party"
           WHERE "contract_id" = main_contract_id
             AND "company_id" = NEW."company_id"
             AND "party_type" = 'awarded'
        ) THEN
          RAISE EXCEPTION 'A subcontract''s awarding party must be the main contract''s awarded party.'
            USING ERRCODE = 'check_violation';
        END IF;
        IF EXISTS (
          SELECT 1 FROM "contract_party"
           WHERE "contract_id" = main_contract_id
             AND "company_id" = NEW."company_id"
             AND "party_type" = 'awarding'
        ) THEN
          RAISE EXCEPTION 'The main contract''s awarding party cannot be a party to its subcontract.'
            USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
      END
      $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER "${PARTY_RULES}"
        BEFORE INSERT OR UPDATE OF "contract_id", "company_id", "party_type"
        ON "contract_party"
        FOR EACH ROW EXECUTE FUNCTION "${PARTY_RULES}"()
    `);
    // Member rows go with their groups.
    await queryRunner.query(
      `DELETE FROM "contract_group"
        WHERE "id" IN (SELECT "group_id" FROM "${BACKFILL}")`,
    );
    await queryRunner.query(`DROP TABLE "${BACKFILL}"`);
  }

  private async findProblems(
    queryRunner: QueryRunner,
    families: Family[],
    names: Map<string, string>,
  ): Promise<string[]> {
    const problems: string[] = [];
    const count = (label: string, n: number) => {
      if (n > 0) problems.push(`${label}: ${n}`);
    };
    const complete = families.filter((family) => family.company_id);
    count(
      'main contracts without a main contractor',
      families.length - complete.length,
    );
    count(
      'main contractors without members',
      complete.filter((family) => !family.created_by_id).length,
    );

    const missingParty = complete.length
      ? ((await queryRunner.query(
          `SELECT COUNT(*)::int AS n
             FROM unnest($1::text[], $2::text[]) AS f(contract_id, company_id)
            WHERE NOT EXISTS (
              SELECT 1 FROM "contract_party" p
               WHERE p."contract_id" = f.contract_id
                 AND p."company_id" = f.company_id)`,
          pairs(complete),
        )) as Array<{ n: number }>)
      : [{ n: 0 }];
    count(
      'subcontracts without the main contractor as a party',
      Number(missingParty[0].n),
    );

    const grouped = complete.length
      ? ((await queryRunner.query(
          `SELECT COUNT(*)::int AS n
             FROM unnest($1::text[], $2::text[]) AS f(contract_id, company_id)
             JOIN "contract_group_member" m
               ON m."contract_id" = f.contract_id
              AND m."company_id" = f.company_id`,
          pairs(complete),
        )) as Array<{ n: number }>)
      : [{ n: 0 }];
    count(
      'contracts already in a group of their main contractor',
      Number(grouped[0].n),
    );

    const taken = complete.length
      ? ((await queryRunner.query(
          `SELECT COUNT(*)::int AS n
             FROM unnest($1::text[], $2::text[]) AS f(company_id, name)
             JOIN "contract_group" g
               ON g."company_id" = f.company_id
              AND lower(g."name") = lower(f.name)`,
          [
            complete.map((family) => family.company_id),
            complete.map((family) => names.get(family.main_id) ?? ''),
          ],
        )) as Array<{ n: number }>)
      : [{ n: 0 }];
    count('group names already in use', Number(taken[0].n));
    return problems;
  }
}

/** "MAIN-001 · Title", cut to fit the column. */
function groupName(family: Family): string {
  const name = `${family.reference_number} · ${family.title}`.trim();
  return name.length <= NAME_LIMIT
    ? name
    : `${name.slice(0, NAME_LIMIT - 1).trimEnd()}…`;
}

/** Every contract of each family, paired with its main contractor. */
function pairs(families: Family[]): [string[], string[]] {
  const contracts: string[] = [];
  const companies: string[] = [];
  for (const family of families) {
    for (const contractId of family.contract_ids) {
      contracts.push(contractId);
      companies.push(family.company_id);
    }
  }
  return [contracts, companies];
}
