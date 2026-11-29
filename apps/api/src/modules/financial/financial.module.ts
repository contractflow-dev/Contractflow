import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TypeOrmUnitOfWork } from '../../common/database/typeorm-unit-of-work';
import { ContractModule } from '../contract/contract-module';
import { IdentityModule } from '../identity/identity.module';
import { InvoiceController } from './controllers/invoice.controller';
import { PaymentController } from './controllers/payment.controller';
import {
  InvoiceAdjustment,
  InvoiceAttachment,
  InvoiceLineItem,
} from './entities/invoice-parts.entity';
import { Invoice } from './entities/invoice.entity';
import { Payment } from './entities/payment.entity';
import {
  INVOICE_READER,
  INVOICE_UNIT_OF_WORK,
  type IInvoiceContext,
} from './interface/invoice-persistence.interface';
import {
  InvoiceContextFactory,
  TypeOrmInvoiceReader,
} from './repositories/invoice-context.factory';
import { InvoiceService } from './services/invoice.service';
import { PaymentService } from './services/payment.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Invoice,
      InvoiceLineItem,
      InvoiceAdjustment,
      InvoiceAttachment,
      Payment,
    ]),
    ContractModule,
    IdentityModule,
  ],
  controllers: [InvoiceController, PaymentController],
  providers: [
    InvoiceService,
    PaymentService,
    {
      provide: INVOICE_UNIT_OF_WORK,
      useFactory: (dataSource: DataSource) =>
        new TypeOrmUnitOfWork<IInvoiceContext>(
          dataSource,
          new InvoiceContextFactory(),
        ),
      inject: [DataSource],
    },
    {
      provide: INVOICE_READER,
      useFactory: (dataSource: DataSource) =>
        new TypeOrmInvoiceReader(dataSource.manager),
      inject: [DataSource],
    },
  ],
})
export class FinancialModule {}
