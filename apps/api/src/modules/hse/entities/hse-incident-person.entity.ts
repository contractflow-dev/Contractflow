import { Column, Entity, JoinColumn, ManyToOne } from 'typeorm';
import { EHseIncidentPersonInvolvement } from '@contractflow/contracts-schema';
import { Contract } from '../../contract/entities/contract.entity';
import { BaseCustomEntity } from '../../cross-cutting/entities/base-custom.entity';
import { CompanyUser } from '../../identity/entities/company-user.entity';
import { HseIncident } from './hse-incident.entity';

/**
 * A person involved in an incident. Personal and medical details: the API
 * returns them to HSE roles only. Fixed once the incident is closed
 * (trigger hse_incident_person_fixed).
 */
@Entity('hse_incident_person')
export class HseIncidentPerson extends BaseCustomEntity {
  @Column({ name: 'contract_id', type: 'varchar', length: 26 })
  contractId!: string;
  @ManyToOne(() => Contract, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contract_id', referencedColumnName: 'id' })
  contract!: Contract;

  @Column({ name: 'hse_incident_id', type: 'varchar', length: 26 })
  hseIncidentId!: string;
  @ManyToOne(() => HseIncident, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'hse_incident_id', referencedColumnName: 'id' })
  hseIncident!: HseIncident;

  @Column({ name: 'position', type: 'int' })
  position!: number;

  @Column({
    name: 'company_user_id',
    type: 'varchar',
    length: 26,
    nullable: true,
  })
  companyUserId!: string | null;
  @ManyToOne(() => CompanyUser, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'company_user_id', referencedColumnName: 'id' })
  companyUser!: CompanyUser | null;

  @Column({ name: 'first_name', type: 'varchar', length: 100 })
  firstName!: string;

  @Column({ name: 'last_name', type: 'varchar', length: 100 })
  lastName!: string;

  @Column({
    name: 'involvement',
    type: 'enum',
    enum: EHseIncidentPersonInvolvement,
  })
  involvement!: EHseIncidentPersonInvolvement;

  @Column({
    name: 'employer_name',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  employerName!: string | null;

  @Column({ name: 'job_title', type: 'varchar', length: 150, nullable: true })
  jobTitle!: string | null;

  @Column({ name: 'phone_number', type: 'varchar', length: 20, nullable: true })
  phoneNumber!: string | null;

  @Column({ name: 'injury_description', type: 'text', nullable: true })
  injuryDescription!: string | null;

  @Column({
    name: 'body_part_affected',
    type: 'varchar',
    length: 100,
    nullable: true,
  })
  bodyPartAffected!: string | null;

  @Column({ name: 'treatment_given', type: 'text', nullable: true })
  treatmentGiven!: string | null;

  @Column({ name: 'statement', type: 'text', nullable: true })
  statement!: string | null;
}
