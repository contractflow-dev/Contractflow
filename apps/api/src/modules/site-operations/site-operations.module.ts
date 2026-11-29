import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TypeOrmUnitOfWork } from '../../common/database/typeorm-unit-of-work';
import { ContractModule } from '../contract/contract-module';
import { IdentityModule } from '../identity/identity.module';
import { DailyLogController } from './controllers/daily-log.controller';
import { SiteOperationsController } from './controllers/site-operations.controller';
import { ContractSite } from './entities/contract-site.entity';
import { InventoryItem } from './entities/inventory-item.entity';
import { InventoryTransaction } from './entities/inventory-transaction.entity';
import {
  SiteDailyLogAttachment,
  SiteDailyLogEquipment,
  SiteDailyLogLabour,
  SiteDailyLogVisitor,
} from './entities/site-daily-log-lines.entity';
import { SiteDailyLog } from './entities/site-daily-log.entity';
import {
  DAILY_LOG_READER,
  DAILY_LOG_UNIT_OF_WORK,
  type IDailyLogContext,
} from './interface/daily-log-persistence.interface';
import { ContractSiteRepository } from './repositories/contract-site.repository';
import {
  DailyLogContextFactory,
  TypeOrmDailyLogReader,
} from './repositories/daily-log-context.factory';
import { InventoryItemRepository } from './repositories/inventory-item.repository';
import { InventoryTransactionRepository } from './repositories/inventory-transaction.repository';
import { DailyLogService } from './services/daily-log.service';
import { SiteOperationsService } from './services/site-operations.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ContractSite,
      SiteDailyLog,
      SiteDailyLogLabour,
      SiteDailyLogEquipment,
      SiteDailyLogVisitor,
      SiteDailyLogAttachment,
      InventoryItem,
      InventoryTransaction,
    ]),
    ContractModule,
    IdentityModule,
  ],
  controllers: [SiteOperationsController, DailyLogController],
  providers: [
    SiteOperationsService,
    DailyLogService,
    ContractSiteRepository,
    InventoryItemRepository,
    InventoryTransactionRepository,
    {
      provide: DAILY_LOG_UNIT_OF_WORK,
      useFactory: (dataSource: DataSource) =>
        new TypeOrmUnitOfWork<IDailyLogContext>(
          dataSource,
          new DailyLogContextFactory(),
        ),
      inject: [DataSource],
    },
    {
      provide: DAILY_LOG_READER,
      useFactory: (dataSource: DataSource) =>
        new TypeOrmDailyLogReader(dataSource.manager),
      inject: [DataSource],
    },
  ],
  exports: [SiteOperationsService],
})
export class SiteOperationsModule {}
