import { Column, Entity, JoinColumn, ManyToOne } from 'typeorm';
import {
  EHseInspectionResult,
  EHseInspectionRiskLevel,
} from '@contractflow/contracts-schema';
import { Contract } from '../../contract/entities/contract.entity';
import { BaseCustomEntity } from '../../cross-cutting/entities/base-custom.entity';
import { HseInspection } from './hse-inspection.entity';

/**
 * One checked item of an inspection. Recorded while the inspection is in
 * progress, fixed afterwards (trigger hse_inspection_finding_fixed).
 */
@Entity('hse_inspection_finding')
export class HseInspectionFinding extends BaseCustomEntity {
  @Column({ name: 'contract_id', type: 'varchar', length: 26 })
  contractId!: string;
  @ManyToOne(() => Contract, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contract_id', referencedColumnName: 'id' })
  contract!: Contract;

  @Column({ name: 'hse_inspection_id', type: 'varchar', length: 26 })
  hseInspectionId!: string;
  @ManyToOne(() => HseInspection, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'hse_inspection_id', referencedColumnName: 'id' })
  hseInspection!: HseInspection;

  @Column({ name: 'item_number', type: 'int' })
  itemNumber!: number;

  @Column({ name: 'category', type: 'varchar', length: 100 })
  category!: string;

  @Column({ name: 'description', type: 'text' })
  description!: string;

  @Column({ name: 'result', type: 'enum', enum: EHseInspectionResult })
  result!: EHseInspectionResult;

  @Column({ name: 'risk_level', type: 'enum', enum: EHseInspectionRiskLevel })
  riskLevel!: EHseInspectionRiskLevel;

  @Column({ name: 'recommendation', type: 'text', nullable: true })
  recommendation!: string | null;
}
