import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TypeOrmUnitOfWork } from '../../common/database/typeorm-unit-of-work';
import { ContractModule } from '../contract/contract-module';
import { FinancialModule } from '../financial/financial.module';
import { IdentityModule } from '../identity/identity.module';
import {
  COMPANY_AUDIT_LOG_WRITER_FACTORY,
  type ICompanyAuditLogWriterFactory,
} from '../identity/repositories/company-audit-log-writer.factory';
import {
  ContractGroupController,
  ContractGroupMembershipController,
} from './controllers/contract-group.controller';
import { ContractGroupMember } from './entities/contract-group-member.entity';
import { ContractGroup } from './entities/contract-group.entity';
import {
  CONTRACT_GROUP_READER,
  CONTRACT_GROUP_UNIT_OF_WORK,
  type IContractGroupContext,
} from './interfaces/contract-group-persistence.interface';
import {
  ContractGroupContextFactory,
  TypeOrmContractGroupReader,
} from './repositories/contract-group-context.factory';
import { ContractGroupService } from './services/contract-group.service';

/**
 * A company's own groups of the contracts it is party to, with an overview
 * of each. Contracts come from the contract module and financial totals from the
 * financial module, through their exported services only.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([ContractGroup, ContractGroupMember]),
    ContractModule,
    FinancialModule,
    IdentityModule,
  ],
  controllers: [ContractGroupController, ContractGroupMembershipController],
  providers: [
    ContractGroupService,
    {
      provide: CONTRACT_GROUP_UNIT_OF_WORK,
      useFactory: (
        dataSource: DataSource,
        audit: ICompanyAuditLogWriterFactory,
      ) =>
        new TypeOrmUnitOfWork<IContractGroupContext>(
          dataSource,
          new ContractGroupContextFactory(audit),
        ),
      inject: [DataSource, COMPANY_AUDIT_LOG_WRITER_FACTORY],
    },
    {
      provide: CONTRACT_GROUP_READER,
      useFactory: (dataSource: DataSource) =>
        new TypeOrmContractGroupReader(dataSource.manager),
      inject: [DataSource],
    },
  ],
})
export class ContractGroupModule {}
