import type { EntityManager } from 'typeorm';
import type {
  IContractNoticeRecord,
  IContractRecipientsReader,
  IRoleHolderRecord,
} from '../interfaces/contract-recipients-persistence.interface';

/** Reads the contract module's own tables only. */
export class TypeOrmContractRecipientsReader implements IContractRecipientsReader {
  constructor(private readonly manager: EntityManager) {}

  findContract: IContractRecipientsReader['findContract'] = async (
    contractId,
  ) => {
    const [row] = (await this.manager.query(
      `SELECT "id", "reference_number" AS "referenceNumber", "title",
              ("deleted_at" IS NOT NULL) AS "archived"
         FROM "contract" WHERE "id" = $1`,
      [contractId],
    )) as IContractNoticeRecord[];
    return row ?? null;
  };

  findPartyCompany: IContractRecipientsReader['findPartyCompany'] = async (
    contractId,
    partyType,
  ) => {
    const [row] = (await this.manager.query(
      `SELECT "company_id" AS "companyId" FROM "contract_party"
        WHERE "contract_id" = $1 AND "party_type" = $2`,
      [contractId, partyType],
    )) as Array<{ companyId: string }>;
    return row?.companyId ?? null;
  };

  findRoleHolders: IContractRecipientsReader['findRoleHolders'] = async (
    contractId,
    partyType,
    roles,
  ) => {
    if (roles.length === 0) return [];
    return (await this.manager.query(
      `SELECT DISTINCT a."company_user_id" AS "companyUserId",
                       a."company_id" AS "companyId"
         FROM "contract_role_assignment" a
         JOIN "contract_party" p ON p."id" = a."contract_party_id"
        WHERE p."contract_id" = $1
          AND p."party_type" = $2
          AND a."company_id" = p."company_id"
          AND a."revoked_at" IS NULL
          AND a."contract_role"::text = ANY($3)
        ORDER BY 1`,
      [contractId, partyType, [...roles]],
    )) as IRoleHolderRecord[];
  };

  holdsRole: IContractRecipientsReader['holdsRole'] = async (
    contractId,
    companyUserId,
    roles,
  ) => {
    const [row] = (await this.manager.query(
      `SELECT EXISTS (
         SELECT 1
           FROM "contract_role_assignment" a
           JOIN "contract_party" p ON p."id" = a."contract_party_id"
          WHERE p."contract_id" = $1
            AND a."company_user_id" = $2
            AND a."company_id" = p."company_id"
            AND a."revoked_at" IS NULL
            AND ($3::text[] IS NULL OR a."contract_role"::text = ANY($3))
       ) AS "holds"`,
      [contractId, companyUserId, roles ? [...roles] : null],
    )) as Array<{ holds: boolean }>;
    return row?.holds === true;
  };

  findAssignedCompany: IContractRecipientsReader['findAssignedCompany'] =
    async (contractId, companyUserId) => {
      const [row] = (await this.manager.query(
        `SELECT a."company_id" AS "companyId"
           FROM "contract_role_assignment" a
           JOIN "contract_party" p ON p."id" = a."contract_party_id"
          WHERE p."contract_id" = $1
            AND a."company_user_id" = $2
            AND a."company_id" = p."company_id"
            AND a."revoked_at" IS NULL
          LIMIT 1`,
        [contractId, companyUserId],
      )) as Array<{ companyId: string }>;
      return row?.companyId ?? null;
    };

  findVisibleContracts: IContractRecipientsReader['findVisibleContracts'] =
    async (reader, contractIds) => {
      if (contractIds.length === 0) return [];
      if (reader.isCompanyAdmin) {
        const parties = (await this.manager.query(
          `SELECT DISTINCT "contract_id" AS "contractId" FROM "contract_party"
            WHERE "company_id" = $1 AND "contract_id" = ANY($2)`,
          [reader.companyId, contractIds],
        )) as Array<{ contractId: string }>;
        return parties.map(({ contractId }) => contractId);
      }
      const rows = (await this.manager.query(
        `SELECT DISTINCT p."contract_id" AS "contractId"
           FROM "contract_role_assignment" a
           JOIN "contract_party" p ON p."id" = a."contract_party_id"
          WHERE a."company_user_id" = $1
            AND a."company_id" = p."company_id"
            AND a."revoked_at" IS NULL
            AND p."contract_id" = ANY($2)`,
        [reader.companyUserId, contractIds],
      )) as Array<{ contractId: string }>;
      return rows.map(({ contractId }) => contractId);
    };
}
