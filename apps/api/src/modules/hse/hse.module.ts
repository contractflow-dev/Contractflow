import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TypeOrmUnitOfWork } from '../../common/database/typeorm-unit-of-work';
import { ContractModule } from '../contract/contract-module';
import { IdentityModule } from '../identity/identity.module';
import { HseController } from './controllers/hse.controller';
import { IncidentController } from './controllers/incident.controller';
import { HseCorrectiveAction } from './entities/hse-corrective-action.entity';
import { HseIncidentPerson } from './entities/hse-incident-person.entity';
import { HseIncident } from './entities/hse-incident.entity';
import { HseInspection } from './entities/hse-inspection.entity';
import { HseInspectionFinding } from './entities/hse-inspection-finding.entity';
import {
  INCIDENT_READER,
  INCIDENT_UNIT_OF_WORK,
  type IIncidentContext,
} from './interface/incident-persistence.interface';
import {
  IncidentContextFactory,
  TypeOrmIncidentReader,
} from './repositories/incident-context.factory';
import { HseInspectionRepository } from './repositories/hse-inspection.repository';
import { HseService } from './services/hse.service';
import { IncidentService } from './services/incident.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      HseIncident,
      HseIncidentPerson,
      HseInspection,
      HseInspectionFinding,
      HseCorrectiveAction,
    ]),
    ContractModule,
    IdentityModule,
  ],
  // IncidentController first: its routes (summary, assignees) are matched
  // before HseController's inspection routes.
  controllers: [IncidentController, HseController],
  providers: [
    HseService,
    IncidentService,
    HseInspectionRepository,
    {
      provide: INCIDENT_UNIT_OF_WORK,
      useFactory: (dataSource: DataSource) =>
        new TypeOrmUnitOfWork<IIncidentContext>(
          dataSource,
          new IncidentContextFactory(),
        ),
      inject: [DataSource],
    },
    {
      provide: INCIDENT_READER,
      useFactory: (dataSource: DataSource) =>
        new TypeOrmIncidentReader(dataSource.manager),
      inject: [DataSource],
    },
  ],
  exports: [HseService],
})
export class HseModule {}
