import type { EntityManager } from 'typeorm';
import {
  ECompanyRole,
  ECompanyStatus,
  ECompanyUserStatus,
} from '@contractflow/contracts-schema';
import type { ICompanyMemberDirectoryReader } from '../interface/company-member-directory-persistence.interface';

const ACTIVE_MEMBER = `
  cu."company_id" = $1
  AND cu."status" = '${ECompanyUserStatus.ACTIVE}'
  AND cu."left_at" IS NULL
  AND c."status" = '${ECompanyStatus.ACTIVE}'
`;

export class TypeOrmCompanyMemberDirectoryReader implements ICompanyMemberDirectoryReader {
  constructor(private readonly manager: EntityManager) {}

  findActiveMemberIds: ICompanyMemberDirectoryReader['findActiveMemberIds'] =
    async (companyId, companyUserIds) => {
      if (companyUserIds.length === 0) return [];
      const rows = (await this.manager.query(
        `SELECT cu."id" FROM "company_user" cu
           JOIN "company" c ON c."id" = cu."company_id"
          WHERE ${ACTIVE_MEMBER} AND cu."id" = ANY($2)`,
        [companyId, companyUserIds],
      )) as Array<{ id: string }>;
      return rows.map(({ id }) => id);
    };

  findActiveAdminIds: ICompanyMemberDirectoryReader['findActiveAdminIds'] =
    async (companyId) => {
      const rows = (await this.manager.query(
        `SELECT cu."id" FROM "company_user" cu
           JOIN "company" c ON c."id" = cu."company_id"
          WHERE ${ACTIVE_MEMBER} AND cu."company_role" = $2
          ORDER BY cu."id"`,
        [companyId, ECompanyRole.COMPANY_ADMIN],
      )) as Array<{ id: string }>;
      return rows.map(({ id }) => id);
    };
}
