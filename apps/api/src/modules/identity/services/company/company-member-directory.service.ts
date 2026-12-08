import { Inject, Injectable } from '@nestjs/common';
import {
  COMPANY_MEMBER_DIRECTORY_READER,
  type ICompanyMemberDirectoryReader,
} from '../../interface/company-member-directory-persistence.interface';

/**
 * Member look-ups for other modules, for deciding whom to tell about work
 * (notifications). It authorizes nothing.
 */
@Injectable()
export class CompanyMemberDirectoryService {
  constructor(
    @Inject(COMPANY_MEMBER_DIRECTORY_READER)
    private readonly reader: ICompanyMemberDirectoryReader,
  ) {}

  /** Of `companyUserIds`, those still active members of `companyId`. */
  findActiveMemberIds(
    companyId: string,
    companyUserIds: string[],
  ): Promise<string[]> {
    return this.reader.findActiveMemberIds(companyId, [
      ...new Set(companyUserIds),
    ]);
  }

  findActiveAdminIds(companyId: string): Promise<string[]> {
    return this.reader.findActiveAdminIds(companyId);
  }
}
