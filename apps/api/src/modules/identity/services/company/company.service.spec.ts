import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { getMetadataArgsStorage } from 'typeorm';
import {
  ECompanyRole,
  ECompanyStatus,
  ECompanyUserStatus,
  ECountryCode,
  ECurrencyCode,
  EUserStatus,
} from '@contractflow/contracts-schema';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { CompanyUser } from '../../entities/company-user.entity';
import { CompanyInvitationRepository } from '../../repositories/company-invitation.repository';
import { CompanyUserRepository } from '../../repositories/company-user.respository';
import { CompanyService } from './company.service';
import type { CompanyVerificationService } from './company-verification.service';

const companyData = {
  id: '01JCOMPANY00000000000000000',
  name: 'ContractFlow Test Ltd',
  legalName: 'ContractFlow Test Limited',
  registrationNumber: 'REG-1',
  taxIdentificationNumber: 'TAX-1',
  email: 'company@example.com',
  phoneNumber: '+10000000000',
  website: '',
  addressLine1: '1 Test Street',
  addressLine2: '',
  city: 'Test City',
  stateRegion: 'California',
  postalCode: '00000',
  countryCode: ECountryCode.US,
  defaultCurrencyCode: ECurrencyCode.USD,
  status: ECompanyStatus.ACTIVE,
};

const companyInput = {
  name: companyData.name,
  legalName: companyData.legalName,
  registrationNumber: companyData.registrationNumber,
  taxIdentificationNumber: companyData.taxIdentificationNumber,
  email: companyData.email,
  phoneNumber: companyData.phoneNumber,
  addressLine1: companyData.addressLine1,
  city: companyData.city,
  stateRegion: companyData.stateRegion,
  postalCode: companyData.postalCode,
  countryCode: companyData.countryCode,
  defaultCurrencyCode: companyData.defaultCurrencyCode,
};

describe('CompanyService', () => {
  let service: CompanyService;
  let users: Record<string, Mock>;
  let companyRepository: Record<string, Mock>;
  let membershipRepository: Record<string, Mock>;
  let invitationRepository: Record<string, Mock>;
  let companyVerification: { sendAfterEmailChange: Mock };
  let execute: Mock;
  let companyCreationContext: Record<string, Mock>;

  beforeEach(() => {
    users = {
      findOne: vi.fn().mockResolvedValue({
        id: '01JUSER0000000000000000000',
        status: EUserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      }),
    };
    companyRepository = {
      create: vi.fn((value) => value),
      save: vi.fn(async (value) => ({ ...companyData, ...value })),
    };
    membershipRepository = {
      create: vi.fn((value) => value),
      save: vi.fn(async (value) => ({
        id: '01JMEMBER000000000000000000',
        createdAt: new Date(),
        ...value,
      })),
      findActiveMembershipsForUser: vi.fn(),
      findAllMembershipsForUser: vi.fn(),
      findCurrentMembershipWithCompany: vi.fn(),
      findActiveMembershipWithCompany: vi.fn(),
      countActiveMembers: vi.fn(),
    };
    invitationRepository = {
      countPending: vi.fn().mockResolvedValue(2),
      countPendingForEmailUnscoped: vi.fn().mockResolvedValue(0),
    };
    companyCreationContext = {
      findUserById: vi.fn((id) => users.findOne({ where: { id } })),
      createCompany: vi.fn(async (value) =>
        companyRepository.save(companyRepository.create(value)),
      ),
      createMembership: vi.fn(async (value) =>
        membershipRepository.save(membershipRepository.create(value)),
      ),
    };
    execute = vi.fn(
      async <T>(work: (context: typeof companyCreationContext) => Promise<T>) =>
        work(companyCreationContext),
    );
    companyVerification = { sendAfterEmailChange: vi.fn() };
    service = new CompanyService(
      { execute } as unknown as ConstructorParameters<typeof CompanyService>[0],
      membershipRepository as unknown as CompanyUserRepository,
      invitationRepository as unknown as CompanyInvitationRepository,
      companyVerification as unknown as CompanyVerificationService,
    );
  });

  it('creates a company and its server-assigned administrator in one transaction', async () => {
    const response = await service.create('user-from-session', companyInput);

    expect(execute).toHaveBeenCalledOnce();
    expect(companyRepository.save).toHaveBeenCalledOnce();
    expect(membershipRepository.save).toHaveBeenCalledOnce();
    expect(membershipRepository.save.mock.calls[0][0]).toMatchObject({
      companyId: companyData.id,
      userId: '01JUSER0000000000000000000',
      companyRole: ECompanyRole.COMPANY_ADMIN,
      status: ECompanyUserStatus.ACTIVE,
    });
    expect(response.company).toMatchObject({ id: companyData.id });
    expect(response.membership.canManageCompany).toBe(true);
    expect(response.membership).not.toHaveProperty('userId');
    expect(companyVerification.sendAfterEmailChange).toHaveBeenCalledWith(
      companyData.id,
    );
  });

  it('stores omitted registration and tax numbers as empty strings', async () => {
    const {
      registrationNumber: _registrationNumber,
      taxIdentificationNumber: _taxIdentificationNumber,
      ...withoutNumbers
    } = companyInput;

    await service.create('user-from-session', withoutNumbers);

    expect(companyRepository.save.mock.calls[0][0]).toMatchObject({
      registrationNumber: '',
      taxIdentificationNumber: '',
    });
  });

  it('stores the canonical name of a state given by name or code', async () => {
    await service.create('user-from-session', {
      ...companyInput,
      countryCode: ECountryCode.NG,
      stateRegion: 'NG-FC',
    });

    expect(companyRepository.save.mock.calls[0][0]).toMatchObject({
      countryCode: ECountryCode.NG,
      stateRegion: 'Federal Capital Territory',
    });
  });

  it('rejects a state of another country without opening a transaction', async () => {
    await expect(
      service.create('user-from-session', {
        ...companyInput,
        countryCode: ECountryCode.US,
        stateRegion: 'Lagos',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(execute).not.toHaveBeenCalled();
  });

  it('allows a blank region for a country without supported subdivisions', async () => {
    await service.create('user-from-session', {
      ...companyInput,
      countryCode: ECountryCode.GI,
      stateRegion: '',
    });

    expect(companyRepository.save.mock.calls[0][0]).toMatchObject({
      countryCode: ECountryCode.GI,
      stateRegion: '',
    });
  });

  it('rejects unauthenticated identity and unverified accounts before writes', async () => {
    users.findOne.mockResolvedValueOnce(null);
    await expect(
      service.create('missing-user', companyInput),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(companyRepository.save).not.toHaveBeenCalled();

    users.findOne.mockResolvedValueOnce({
      id: 'user-id',
      status: EUserStatus.ACTIVE,
      emailVerifiedAt: null,
    });
    await expect(
      service.create('unverified-user', companyInput),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(companyRepository.save).not.toHaveBeenCalled();
  });

  it('propagates a membership failure so the encompassing transaction rolls back', async () => {
    membershipRepository.save.mockRejectedValueOnce(
      new Error('membership insert failed'),
    );

    await expect(
      service.create('01JUSER0000000000000000000', companyInput),
    ).rejects.toThrow('membership insert failed');
    expect(companyRepository.save).toHaveBeenCalledOnce();
    expect(execute).toHaveBeenCalledOnce();
  });

  it('lists only active memberships belonging to the requested user', async () => {
    const membership = {
      id: 'membership-id',
      companyId: companyData.id,
      companyRole: ECompanyRole.COMPANY_ADMIN,
      status: ECompanyUserStatus.ACTIVE,
      company: companyData,
    };
    const inactiveMembership = {
      ...membership,
      id: 'inactive-membership-id',
      company: { ...companyData, status: ECompanyStatus.INACTIVE },
    };
    membershipRepository.findActiveMembershipsForUser.mockResolvedValue([
      membership,
      inactiveMembership,
    ]);

    const companies = await service.listForUser('current-user');

    expect(
      membershipRepository.findActiveMembershipsForUser,
    ).toHaveBeenCalledWith('current-user');
    expect(companies).toHaveLength(1);
    expect(companies[0].company.id).toBe(companyData.id);
  });

  it('summarizes why a user has or lacks company access without exposing companies', async () => {
    const active = {
      id: 'active-membership',
      status: ECompanyUserStatus.ACTIVE,
      leftAt: null,
      company: companyData,
    };
    const removed = {
      ...active,
      id: 'removed-membership',
      status: ECompanyUserStatus.INACTIVE,
      leftAt: new Date('2026-01-01T00:00:00Z'),
    };
    const inactiveCompany = {
      ...active,
      id: 'inactive-company-membership',
      company: { ...companyData, status: ECompanyStatus.INACTIVE },
    };
    membershipRepository.findAllMembershipsForUser.mockResolvedValue([
      active,
      removed,
      inactiveCompany,
    ]);

    await expect(service.getAccessSummary('current-user')).resolves.toEqual({
      activeCompanyCount: 1,
      hasEndedMembership: true,
      hasInactiveCompanyMembership: true,
      pendingInvitationCount: 0,
    });
    expect(
      membershipRepository.findAllMembershipsForUser,
    ).toHaveBeenCalledWith('current-user');
  });

  it('reports a new user with no memberships as having nothing to recover', async () => {
    membershipRepository.findAllMembershipsForUser.mockResolvedValue([]);

    await expect(service.getAccessSummary('new-user')).resolves.toEqual({
      activeCompanyCount: 0,
      hasEndedMembership: false,
      hasInactiveCompanyMembership: false,
      pendingInvitationCount: 0,
    });
  });

  it('counts pending invitations to a verified email so an invitee skips company setup', async () => {
    membershipRepository.findAllMembershipsForUser.mockResolvedValue([]);
    invitationRepository.countPendingForEmailUnscoped.mockResolvedValue(1);

    await expect(
      service.getAccessSummary('invitee', 'invitee@example.com', true),
    ).resolves.toMatchObject({
      activeCompanyCount: 0,
      pendingInvitationCount: 1,
    });
    expect(
      invitationRepository.countPendingForEmailUnscoped,
    ).toHaveBeenCalledWith('invitee@example.com', expect.any(Date));
  });

  it('does not count invitations to an email that is not verified', async () => {
    membershipRepository.findAllMembershipsForUser.mockResolvedValue([]);
    invitationRepository.countPendingForEmailUnscoped.mockResolvedValue(3);

    await expect(
      service.getAccessSummary('invitee', 'invitee@example.com', false),
    ).resolves.toMatchObject({ pendingInvitationCount: 0 });
    expect(
      invitationRepository.countPendingForEmailUnscoped,
    ).not.toHaveBeenCalled();
  });

  it('requires active membership and administrator role for the admin overview', async () => {
    membershipRepository.findActiveMembershipWithCompany.mockResolvedValue({
      id: 'membership-id',
      companyId: companyData.id,
      companyRole: ECompanyRole.MEMBER,
      status: ECompanyUserStatus.ACTIVE,
      company: companyData,
    });
    await expect(
      service.getAdminOverview('user-id', companyData.id),
    ).rejects.toThrow('Only company administrators can access dashboard data.');
    expect(
      membershipRepository.findActiveMembershipWithCompany,
    ).toHaveBeenCalledWith('user-id', companyData.id);
    expect(membershipRepository.countActiveMembers).not.toHaveBeenCalled();
    expect(invitationRepository.countPending).not.toHaveBeenCalled();

    membershipRepository.findActiveMembershipWithCompany.mockResolvedValueOnce(
      null,
    );
    await expect(
      service.getAdminOverview('another-user', companyData.id),
    ).rejects.toThrow('Active company membership is required.');

    membershipRepository.findActiveMembershipWithCompany.mockResolvedValueOnce({
      id: 'membership-id',
      companyId: companyData.id,
      companyRole: ECompanyRole.COMPANY_ADMIN,
      status: ECompanyUserStatus.ACTIVE,
      company: { ...companyData, status: ECompanyStatus.INACTIVE },
    });
    await expect(
      service.getAdminOverview('admin-user', companyData.id),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('gives an administrator the company, membership and member counts', async () => {
    membershipRepository.findActiveMembershipWithCompany.mockResolvedValue({
      id: 'membership-id',
      companyId: companyData.id,
      companyRole: ECompanyRole.COMPANY_ADMIN,
      status: ECompanyUserStatus.ACTIVE,
      leftAt: null,
      company: companyData,
    });
    membershipRepository.countActiveMembers.mockResolvedValue(3);

    await expect(
      service.getAdminOverview('admin-user', companyData.id),
    ).resolves.toMatchObject({
      company: { id: companyData.id },
      membership: { canManageCompany: true },
      activeMembershipCount: 3,
      pendingInvitationCount: 2,
    });
    expect(membershipRepository.countActiveMembers).toHaveBeenCalledWith(
      companyData.id,
    );
    expect(invitationRepository.countPending).toHaveBeenCalledWith({
      companyId: companyData.id,
    });
  });

  it('reports an existing database-level unique membership index', () => {
    const index = getMetadataArgsStorage().indices.find(
      (item) =>
        item.target === CompanyUser &&
        item.name === 'uq_company_user_active_company_user',
    );
    expect(index?.unique).toBe(true);
  });
});
