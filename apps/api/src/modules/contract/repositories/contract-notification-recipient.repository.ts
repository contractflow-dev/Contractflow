import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository, SelectQueryBuilder } from 'typeorm';
import {
  ECompanyRole,
  ECompanyUserStatus,
  EPartyType,
  type ContractRole,
} from '@contractflow/contracts-schema';
import { CompanyUser } from '../../identity/entities/company-user.entity';
import { ContractParty } from '../entities/contract-party.entity';
import { ContractRoleAssignment } from '../entities/contract-role-assignment.entity';
import { Contract } from '../entities/contract.entity';
import type {
  ContractSide,
  IContractNotificationRecipientReader,
  INotificationRecipient,
} from '../interfaces/contract-notification-recipient.interface';

const PARTY_TYPE: Record<ContractSide, EPartyType> = {
  client: EPartyType.AWARDING,
  contractor: EPartyType.AWARDED,
};

/**
 * The contract module's answer to "who should hear about this". Members are
 * read the way contract visibility reads them (`ContractRepository`): active,
 * not left, in a company that is a party to the contract.
 */
@Injectable()
export class ContractNotificationRecipientRepository implements IContractNotificationRecipientReader {
  constructor(
    @InjectRepository(Contract)
    private readonly contracts: Repository<Contract>,
    @InjectRepository(ContractParty)
    private readonly parties: Repository<ContractParty>,
  ) {}

  async findContractReference(contractId: string): Promise<string | null> {
    const row = await this.contracts
      .createQueryBuilder('contract')
      .select('contract.referenceNumber', 'referenceNumber')
      .where('contract.id = :contractId', { contractId })
      .andWhere('contract.deletedAt IS NULL')
      .getRawOne<{ referenceNumber: string }>();
    return row?.referenceNumber ?? null;
  }

  async findRoleHolders(
    contractId: string,
    side: ContractSide | undefined,
    roles: readonly string[] | undefined,
  ): Promise<INotificationRecipient[]> {
    if (roles && roles.length === 0) return [];
    const query = this.members(contractId, side).innerJoin(
      ContractRoleAssignment,
      'assignment',
      'assignment.contractPartyId = party.id AND assignment.companyUserId = member.id AND assignment.companyId = party.companyId AND assignment.revokedAt IS NULL',
    );
    if (roles) {
      query.andWhere('assignment.role IN (:...roles)', { roles: [...roles] });
    }
    return this.distinct(query);
  }

  findCompanyAdmins(
    contractId: string,
    side: ContractSide,
  ): Promise<INotificationRecipient[]> {
    return this.distinct(
      this.members(contractId, side).andWhere('member.companyRole = :admin', {
        admin: ECompanyRole.COMPANY_ADMIN,
      }),
    );
  }

  async findMember(
    contractId: string,
    companyUserId: string,
  ): Promise<INotificationRecipient | null> {
    const [member] = await this.distinct(
      this.members(contractId, undefined).andWhere(
        'member.id = :companyUserId',
        { companyUserId },
      ),
    );
    return member ?? null;
  }

  async findHeldRoles(
    contractId: string,
    companyUserId: string,
  ): Promise<ContractRole[]> {
    const rows = await this.members(contractId, undefined)
      .innerJoin(
        ContractRoleAssignment,
        'assignment',
        'assignment.contractPartyId = party.id AND assignment.companyUserId = member.id AND assignment.companyId = party.companyId AND assignment.revokedAt IS NULL',
      )
      .andWhere('member.id = :companyUserId', { companyUserId })
      .select('assignment.role', 'role')
      .distinct(true)
      .getRawMany<{ role: ContractRole }>();
    return rows.map(({ role }) => role);
  }

  /** Active members of the contract's party companies (one side or both). */
  private members(
    contractId: string,
    side: ContractSide | undefined,
  ): SelectQueryBuilder<ContractParty> {
    const query = this.parties
      .createQueryBuilder('party')
      .innerJoin(Contract, 'contract', 'contract.id = party.contractId')
      .innerJoin(CompanyUser, 'member', 'member.companyId = party.companyId')
      .where('party.contractId = :contractId', { contractId })
      .andWhere('contract.deletedAt IS NULL')
      .andWhere('member.status = :active', {
        active: ECompanyUserStatus.ACTIVE,
      })
      .andWhere('member.leftAt IS NULL');
    if (side) {
      query.andWhere('party.partyType = :partyType', {
        partyType: PARTY_TYPE[side],
      });
    }
    return query;
  }

  private async distinct(
    query: SelectQueryBuilder<ContractParty>,
  ): Promise<INotificationRecipient[]> {
    const rows = await query
      .select('member.userId', 'userId')
      .addSelect('member.companyId', 'companyId')
      .addSelect('member.id', 'companyUserId')
      .distinct(true)
      .orderBy('member.id', 'ASC')
      .getRawMany<INotificationRecipient>();
    return rows;
  }
}
