import { Column, Entity, JoinColumn, ManyToOne } from 'typeorm';
import { Contract } from '../../contract/entities/contract.entity';
import { BaseCustomEntity } from '../../cross-cutting/entities/base-custom.entity';
import { ContractGroup } from './contract-group.entity';

/**
 * One contract in one of a company's groups. A contract is in at most one
 * group per company (`uq_contract_group_member_company_contract`), and only
 * a party company may group it (trigger `contract_group_member_rules`).
 * Moving a contract to another group updates `group_id`.
 */
@Entity('contract_group_member')
export class ContractGroupMember extends BaseCustomEntity {
  @Column({ name: 'company_id', type: 'varchar', length: 26 })
  companyId!: string;

  @Column({ name: 'group_id', type: 'varchar', length: 26 })
  groupId!: string;
  @ManyToOne(() => ContractGroup, { onDelete: 'CASCADE' })
  @JoinColumn([
    { name: 'group_id', referencedColumnName: 'id' },
    { name: 'company_id', referencedColumnName: 'companyId' },
  ])
  group!: ContractGroup;

  @Column({ name: 'contract_id', type: 'varchar', length: 26 })
  contractId!: string;
  @ManyToOne(() => Contract, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contract_id', referencedColumnName: 'id' })
  contract!: Contract;

  /** The member (`company_user`) who put it in the group, in the same company. */
  @Column({ name: 'added_by_id', type: 'varchar', length: 26 })
  addedById!: string;
}
