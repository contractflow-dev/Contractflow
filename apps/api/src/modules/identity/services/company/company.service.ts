import {
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ECompanyRole,
  ECompanyStatus,
  ECompanyUserStatus,
  EUserStatus,
} from '@contractflow/contracts-schema';
import { resolveStateRegion } from '../../../../common/application/state-region';
import type { CompanyUser } from '../../entities/company-user.entity';
import { CompanyInvitationRepository } from '../../repositories/company-invitation.repository';
import { CompanyResponseDto } from '../../dto/company/responses/company-response.dto';
import { CreateCompanyRequestDto } from '../../dto/company/requests/create-company-request.dto';
import { CompanyUserRepository } from '../../repositories/company-user.respository';
import { CompanyVerificationService } from './company-verification.service';
import {
  COMPANY_CREATION_UNIT_OF_WORK,
  type ICompanyCreationUnitOfWork,
} from '../../interface/company-creation-persistence.interface';

import type {
  ICompanyAccessResponse,
  ICompanyAccessSummaryResponse,
  ICompanyMembershipResponse,
  ICompanyProfileResponse,
} from '@contractflow/contracts-schema';

/** What identity knows for a company administrator's dashboard. */
export interface CompanyAdminOverview {
  company: ICompanyProfileResponse;
  membership: ICompanyMembershipResponse;
  activeMembershipCount: number;
  pendingInvitationCount: number;
}

@Injectable()
export class CompanyService {
  constructor(
    @Inject(COMPANY_CREATION_UNIT_OF_WORK)
    private readonly companyCreation: ICompanyCreationUnitOfWork,
    private readonly companyUserRepository: CompanyUserRepository,
    private readonly invitationRepository: CompanyInvitationRepository,
    private readonly companyVerification: CompanyVerificationService,
  ) {}

  async create(
    userId: string,
    dto: CreateCompanyRequestDto,
  ): Promise<ICompanyAccessResponse> {
    const stateRegion = resolveStateRegion(dto.countryCode, dto.stateRegion);
    const result = await this.companyCreation.execute(async (context) => {
      const user = await context.findUserById(userId);

      if (!user) {
        throw new UnauthorizedException('Authentication required.');
      }

      if (user.status !== EUserStatus.ACTIVE || !user.emailVerifiedAt) {
        throw new ForbiddenException(
          'Only verified, active accounts can create companies.',
        );
      }

      const savedCompany = await context.createCompany({
        ...dto,
        stateRegion,
        registrationNumber: dto.registrationNumber ?? '',
        taxIdentificationNumber: dto.taxIdentificationNumber ?? '',
        website: dto.website ?? '',
        addressLine2: dto.addressLine2 ?? '',
        status: ECompanyStatus.ACTIVE,
        verifiedAt: null,
      });

      const savedMembership = await context.createMembership({
        companyId: savedCompany.id,
        userId: user.id,
        companyRole: ECompanyRole.COMPANY_ADMIN,
        jobTitle: 'Company Administrator',
        status: ECompanyUserStatus.ACTIVE,
        joinedAt: new Date(),
        leftAt: null,
      });

      return {
        company: savedCompany,
        membership: savedMembership,
      };
    });

    await this.companyVerification.sendAfterEmailChange(result.company.id);

    return {
      company: CompanyResponseDto.fromEntity(result.company),
      membership: this.mapMembership(result.membership),
    };
  }

  async listForUser(userId: string): Promise<ICompanyAccessResponse[]> {
    const memberships =
      await this.companyUserRepository.findActiveMembershipsForUser(userId);

    return memberships
      .filter(
        (membership) => membership.company.status === ECompanyStatus.ACTIVE,
      )
      .map((membership) => ({
        company: CompanyResponseDto.fromEntity(membership.company),
        membership: this.mapMembership(membership),
      }));
  }

  /**
   * `email` counts pending invitations only once it is verified, so a new
   * invitee is sent to their invitation rather than to company setup.
   */
  async getAccessSummary(
    userId: string,
    email?: string,
    isEmailVerified = false,
  ): Promise<ICompanyAccessSummaryResponse> {
    const [memberships, pendingInvitationCount] = await Promise.all([
      this.companyUserRepository.findAllMembershipsForUser(userId),
      email && isEmailVerified
        ? this.invitationRepository.countPendingForEmailUnscoped(
            email,
            new Date(),
          )
        : Promise.resolve(0),
    ]);
    const summary: ICompanyAccessSummaryResponse = {
      activeCompanyCount: 0,
      hasEndedMembership: false,
      hasInactiveCompanyMembership: false,
      pendingInvitationCount,
    };

    for (const membership of memberships) {
      // Same definition of "active" as findActiveMembershipsForUser.
      if (
        membership.status !== ECompanyUserStatus.ACTIVE ||
        membership.leftAt !== null
      ) {
        summary.hasEndedMembership = true;
      } else if (membership.company?.status === ECompanyStatus.ACTIVE) {
        summary.activeCompanyCount += 1;
      } else {
        summary.hasInactiveCompanyMembership = true;
      }
    }

    return summary;
  }

  async getCurrent(userId: string): Promise<ICompanyProfileResponse> {
    const membership =
      await this.companyUserRepository.findCurrentMembershipWithCompany(userId);

    if (
      !membership?.company ||
      membership.company.status !== ECompanyStatus.ACTIVE
    ) {
      throw new ForbiddenException('Active company membership is required');
    }

    return CompanyResponseDto.fromEntity(membership.company);
  }

  async getMembership(
    userId: string,
    companyId: string,
  ): Promise<ICompanyAccessResponse> {
    const membership =
      await this.companyUserRepository.findActiveMembershipWithCompany(
        userId,
        companyId,
      );

    if (
      !membership?.company ||
      membership.company.status !== ECompanyStatus.ACTIVE
    ) {
      throw new ForbiddenException('Active company membership is required.');
    }

    return {
      company: CompanyResponseDto.fromEntity(membership.company),
      membership: this.mapMembership(membership),
    };
  }

  /**
   * The caller's company and membership with its member and invitation
   * counts, for an active Company Administrator only. The company dashboard
   * adds the contract portfolio to it.
   */
  async getAdminOverview(
    userId: string,
    companyId: string,
  ): Promise<CompanyAdminOverview> {
    const membership =
      await this.companyUserRepository.findActiveMembershipWithCompany(
        userId,
        companyId,
      );

    if (
      !membership?.company ||
      membership.company.status !== ECompanyStatus.ACTIVE
    ) {
      throw new ForbiddenException('Active company membership is required.');
    }

    if (membership.companyRole !== ECompanyRole.COMPANY_ADMIN) {
      throw new ForbiddenException(
        'Only company administrators can access dashboard data.',
      );
    }

    const [activeMembershipCount, pendingInvitationCount] = await Promise.all([
      this.companyUserRepository.countActiveMembers(companyId),
      this.invitationRepository.countPending({ companyId }),
    ]);

    return {
      company: CompanyResponseDto.fromEntity(membership.company),
      membership: this.mapMembership(membership),
      activeMembershipCount,
      pendingInvitationCount,
    };
  }

  private mapMembership(membership: CompanyUser): ICompanyMembershipResponse {
    return {
      id: membership.id,
      companyId: membership.companyId,
      companyRole: membership.companyRole,
      status: membership.status,
      canManageCompany: membership.companyRole === ECompanyRole.COMPANY_ADMIN,
    };
  }
}
