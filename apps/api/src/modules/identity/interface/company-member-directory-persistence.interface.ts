/** Injection token for the member look-ups other modules may make. */
export const COMPANY_MEMBER_DIRECTORY_READER = Symbol(
  'COMPANY_MEMBER_DIRECTORY_READER',
);

/**
 * Which memberships are active, in an active company: membership `status`
 * active and not left. Identity's own rule, offered to other modules so
 * they never read `company_user` themselves.
 */
export interface ICompanyMemberDirectoryReader {
  /** Of `companyUserIds`, those still active members of `companyId`. */
  findActiveMemberIds(
    companyId: string,
    companyUserIds: string[],
  ): Promise<string[]>;
  /** The company's active Company Administrators' membership ids. */
  findActiveAdminIds(companyId: string): Promise<string[]>;
}
