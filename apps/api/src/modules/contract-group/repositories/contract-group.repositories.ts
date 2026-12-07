import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { CompanyScopedRepository } from '../../../common/database/repositories/company-scoped.repository';
import type { ICompanyScope } from '../../../common/database/repositories/company-scope.interface';
import { ContractGroupMember } from '../entities/contract-group-member.entity';
import { ContractGroup } from '../entities/contract-group.entity';

type Scope = ICompanyScope;

/** A company's contract groups. Every query is limited to that company. */
@Injectable()
export class ContractGroupRepository extends CompanyScopedRepository<ContractGroup> {
  constructor(
    @InjectRepository(ContractGroup) repository: Repository<ContractGroup>,
  ) {
    super(repository);
  }

  findForUpdate(scope: Scope, groupId: string) {
    return this.findOne(scope, {
      where: { id: groupId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  async nameTaken(
    scope: Scope,
    name: string,
    exceptId?: string,
  ): Promise<boolean> {
    const query = this.scopedQuery(scope, 'grp').andWhere(
      'lower(grp.name) = lower(:name)',
      { name },
    );
    if (exceptId) query.andWhere('grp.id <> :exceptId', { exceptId });
    return (await query.getCount()) > 0;
  }

  createGroup(
    scope: Scope,
    data: Pick<ContractGroup, 'name' | 'description' | 'createdById'>,
  ) {
    return this.save(scope, this.create(scope, data));
  }

  async page(scope: Scope, page: { skip: number; take: number }) {
    const [items, total] = await this.scopedQuery(scope, 'grp')
      .orderBy('lower(grp.name)', 'ASC')
      .addOrderBy('grp.id', 'ASC')
      .skip(page.skip)
      .take(page.take)
      .getManyAndCount();
    return { items, total };
  }
}

/** Contracts in a company's groups. Every query is limited to that company. */
@Injectable()
export class ContractGroupMemberRepository extends CompanyScopedRepository<ContractGroupMember> {
  constructor(
    @InjectRepository(ContractGroupMember)
    repository: Repository<ContractGroupMember>,
  ) {
    super(repository);
  }

  findForUpdate(scope: Scope, contractId: string) {
    return this.findOne(scope, {
      where: { contractId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  createMember(
    scope: Scope,
    data: Pick<ContractGroupMember, 'groupId' | 'contractId' | 'addedById'>,
  ) {
    return this.save(scope, this.create(scope, data));
  }

  async contractIdsOf(scope: Scope, groupIds: string[]) {
    if (groupIds.length === 0) return [];
    return this.scopedQuery(scope, 'member')
      .andWhere('member.groupId IN (:...groupIds)', { groupIds })
      .select('member.groupId', 'groupId')
      .addSelect('member.contractId', 'contractId')
      .getRawMany<{ groupId: string; contractId: string }>();
  }

  async groupOfContract(
    scope: Scope,
    contractId: string,
  ): Promise<{ id: string; name: string } | null> {
    const row = await this.scopedQuery(scope, 'member')
      .innerJoin(
        ContractGroup,
        'grp',
        'grp.id = member.groupId AND grp.companyId = member.companyId',
      )
      .andWhere('member.contractId = :contractId', { contractId })
      .select('grp.id', 'id')
      .addSelect('grp.name', 'name')
      .getRawOne<{ id: string; name: string }>();
    return row ?? null;
  }
}
