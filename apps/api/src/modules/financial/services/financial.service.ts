import { Injectable } from '@nestjs/common';
import type { Payment as PaymentResponse } from '@contractflow/contracts-schema';
import { ContractAccessService } from '../../contract/services/contract-access.service';
import { ContractResourceReader } from '../../contract/services/contract-resource-reader';
import { toPaymentResponse } from '../dto/financial-response.dto';
import type { Payment } from '../entities/payment.entity';
import { PaymentRepository } from '../repositories/payment.repository';

/**
 * The Finance workspace's payment reader. Invoices have their own workflow
 * service (`InvoiceService`); payments get theirs next.
 */
@Injectable()
export class FinancialService {
  readonly payments: ContractResourceReader<Payment, PaymentResponse>;

  constructor(access: ContractAccessService, payments: PaymentRepository) {
    this.payments = new ContractResourceReader(
      access,
      payments,
      'finance',
      'Payment',
      toPaymentResponse,
    );
  }
}
