import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TypeOrmUnitOfWork } from '../../common/database/typeorm-unit-of-work';
import { ContractModule } from '../contract/contract-module';
import { CrossCuttingModule } from '../cross-cutting/cross-cutting.module';
import { IdentityModule } from '../identity/identity.module';
import { CompanyProgressController } from './controllers/company-progress.controller';
import { DeliveryController } from './controllers/delivery.controller';
import { VariationController } from './controllers/variation.controller';
import { ContractStage } from './entities/contract-stage.entity';
import { ContractStageHistory } from './entities/contract-stage-history.entity';
import { LifecycleTemplate } from './entities/lifecycle-template.entity';
import { LifecycleTemplateStage } from './entities/lifecycle-template-stage.entity';
import { LifecycleTemplateVersion } from './entities/lifecycle-template-version.entity';
import { ContractVariation } from './entities/contract-variation.entity';
import {
  ContractVariationApproval,
  ContractVariationEvidence,
  ContractVariationHistory,
  ContractVariationImpact,
} from './entities/contract-variation-records.entity';
import { MilestoneDecision } from './entities/milestone-decision.entity';
import { MilestoneOutstandingItem } from './entities/milestone-outstanding-item.entity';
import { MilestoneSubmissionEvidence } from './entities/milestone-submission-evidence.entity';
import { MilestoneSubmissionItem } from './entities/milestone-submission-item.entity';
import { MilestoneSubmission } from './entities/milestone-submission.entity';
import { Milestone } from './entities/milestone.entity';
import { COMPANY_PROGRESS_READER } from './interface/company-progress-persistence.interface';
import {
  MILESTONE_WORKFLOW_READER,
  MILESTONE_WORKFLOW_UNIT_OF_WORK,
  type IMilestoneWorkflowContext,
} from './interface/milestone-workflow-persistence.interface';
import {
  VARIATION_WORKFLOW_READER,
  VARIATION_WORKFLOW_UNIT_OF_WORK,
  type IVariationWorkflowContext,
} from './interface/variation-workflow-persistence.interface';
import { TypeOrmCompanyProgressReader } from './repositories/company-progress.repository';
import { ContractStageRepository } from './repositories/contract-stage.repository';
import { ContractVariationRepository } from './repositories/contract-variation.repository';
import { MilestoneRepository } from './repositories/milestone.repository';
import {
  MilestoneDecisionRepository,
  MilestoneOutstandingItemRepository,
  MilestoneSubmissionEvidenceRepository,
  MilestoneSubmissionItemRepository,
  MilestoneSubmissionRepository,
} from './repositories/milestone-history.repositories';
import {
  MilestoneWorkflowContextFactory,
  TypeOrmMilestoneWorkflowReader,
} from './repositories/milestone-workflow-context.factory';
import {
  TypeOrmVariationWorkflowReader,
  VariationWorkflowContextFactory,
} from './repositories/variation-workflow-context.factory';
import { CompanyProgressService } from './services/company-progress.service';
import { DeliveryService } from './services/delivery.service';
import { MilestoneReadService } from './services/milestone-read.service';
import { MilestoneWorkflowService } from './services/milestone-workflow.service';
import { VariationWorkflowService } from './services/variation-workflow.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ContractStage,
      ContractStageHistory,
      LifecycleTemplate,
      LifecycleTemplateVersion,
      LifecycleTemplateStage,
      Milestone,
      ContractVariation,
      ContractVariationImpact,
      ContractVariationEvidence,
      ContractVariationApproval,
      ContractVariationHistory,
      MilestoneSubmission,
      MilestoneSubmissionEvidence,
      MilestoneDecision,
      MilestoneOutstandingItem,
      MilestoneSubmissionItem,
    ]),
    ContractModule,
    IdentityModule,
    CrossCuttingModule,
  ],
  controllers: [
    DeliveryController,
    VariationController,
    CompanyProgressController,
  ],
  providers: [
    DeliveryService,
    CompanyProgressService,
    {
      provide: COMPANY_PROGRESS_READER,
      useFactory: (dataSource: DataSource) =>
        new TypeOrmCompanyProgressReader(dataSource.manager),
      inject: [DataSource],
    },
    MilestoneReadService,
    MilestoneWorkflowService,
    VariationWorkflowService,
    ContractStageRepository,
    MilestoneRepository,
    ContractVariationRepository,
    MilestoneSubmissionRepository,
    MilestoneSubmissionEvidenceRepository,
    MilestoneDecisionRepository,
    MilestoneOutstandingItemRepository,
    MilestoneSubmissionItemRepository,
    {
      provide: MILESTONE_WORKFLOW_UNIT_OF_WORK,
      useFactory: (dataSource: DataSource) =>
        new TypeOrmUnitOfWork<IMilestoneWorkflowContext>(
          dataSource,
          new MilestoneWorkflowContextFactory(),
        ),
      inject: [DataSource],
    },
    {
      provide: VARIATION_WORKFLOW_UNIT_OF_WORK,
      useFactory: (dataSource: DataSource) =>
        new TypeOrmUnitOfWork<IVariationWorkflowContext>(
          dataSource,
          new VariationWorkflowContextFactory(),
        ),
      inject: [DataSource],
    },
    {
      provide: VARIATION_WORKFLOW_READER,
      useFactory: (dataSource: DataSource) =>
        new TypeOrmVariationWorkflowReader(dataSource.manager),
      inject: [DataSource],
    },
    {
      provide: MILESTONE_WORKFLOW_READER,
      useFactory: (dataSource: DataSource) =>
        new TypeOrmMilestoneWorkflowReader(dataSource.manager),
      inject: [DataSource],
    },
  ],
  exports: [DeliveryService],
})
export class DeliveryModule {}
