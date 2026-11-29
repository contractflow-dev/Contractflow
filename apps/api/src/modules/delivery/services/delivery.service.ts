import { Injectable } from '@nestjs/common';
import type {
  ContractStage as ContractStageResponse,
  Milestone as MilestoneResponse,
} from '@contractflow/contracts-schema';
import { ContractAccessService } from '../../contract/services/contract-access.service';
import { ContractResourceReader } from '../../contract/services/contract-resource-reader';
import {
  toContractStageResponse,
  toMilestoneResponse,
} from '../dto/delivery-response.dto';
import type { ContractStage } from '../entities/contract-stage.entity';
import type { Milestone } from '../entities/milestone.entity';
import { ContractStageRepository } from '../repositories/contract-stage.repository';
import { MilestoneRepository } from '../repositories/milestone.repository';

/**
 * Generic Project workspace readers. Variations have their own workflow
 * service (`VariationWorkflowService`).
 */
@Injectable()
export class DeliveryService {
  readonly stages: ContractResourceReader<ContractStage, ContractStageResponse>;
  readonly milestones: ContractResourceReader<Milestone, MilestoneResponse>;

  constructor(
    access: ContractAccessService,
    stages: ContractStageRepository,
    milestones: MilestoneRepository,
  ) {
    this.stages = new ContractResourceReader(
      access,
      stages,
      'project',
      'Contract stage',
      toContractStageResponse,
    );
    this.milestones = new ContractResourceReader(
      access,
      milestones,
      'project',
      'Milestone',
      toMilestoneResponse,
    );
  }
}
