import { Column, Entity, JoinColumn, ManyToOne } from 'typeorm';
import { BaseCustomEntity } from '../../cross-cutting/entities/base-custom.entity';
import { Company } from '../../identity/entities/company.entity';

/**
 * A company's own grouping of the contracts it is party to. Private to that
 * company. Names are unique per company, ignoring case
 * (`uq_contract_group_company_name`). Hard-deleted; deleting one ungroups
 * its contracts.
 */
@Entity('contract_group')
export class ContractGroup extends BaseCustomEntity {
  @Column({ name: 'company_id', type: 'varchar', length: 26 })
  companyId!: string;
  @ManyToOne(() => Company, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'company_id', referencedColumnName: 'id' })
  company!: Company;

  @Column({ name: 'name', type: 'varchar', length: 120 })
  name!: string;

  @Column({ name: 'description', type: 'text', nullable: true })
  description!: string | null;

  /** The member (`company_user`) who created it, in the same company. */
  @Column({ name: 'created_by_id', type: 'varchar', length: 26 })
  createdById!: string;
}
