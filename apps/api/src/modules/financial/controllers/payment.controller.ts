import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentCompanyId } from '../../../common/decorators/current-company-id.decorator';
import { CurrentContractId } from '../../../common/decorators/current-contract-id.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { CompanyContextGuard } from '../../../common/guards/company-context.guard';
import { ContractContextGuard } from '../../../common/guards/contract-context.guard';
import { ParseUlidPipe } from '../../../common/pipes/parse-ulid.pipe';
import type { AuthenticatedUser } from '../../identity/interface/auth-context.interface';
import {
  ListPaymentsRequestDto,
  RecordPaymentRequestDto,
  RejectPaymentRequestDto,
} from '../dto/payment-request.dto';
import { PaymentService } from '../services/payment.service';

/**
 * Payments, Finance workspace. The client's finance role records them, a
 * Finance Director approves or rejects them, and the contractor's finance
 * role confirms receipt. The company and contract come from the headers;
 * the service decides.
 */
@Controller('contract')
@UseGuards(CompanyContextGuard, ContractContextGuard)
export class PaymentController {
  constructor(private readonly payments: PaymentService) {}

  @Get('payments')
  list(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Query() query: ListPaymentsRequestDto,
  ) {
    return this.payments.list(
      { userId: user.id, companyId, contractId },
      query,
    );
  }

  @Get('payments/:paymentId')
  get(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('paymentId', ParseUlidPipe) paymentId: string,
  ) {
    return this.payments.get(
      { userId: user.id, companyId, contractId },
      paymentId,
    );
  }

  @Post('payments')
  record(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Body() body: RecordPaymentRequestDto,
  ) {
    return this.payments.record(
      { userId: user.id, companyId, contractId },
      body,
    );
  }

  @Post('payments/:paymentId/approve')
  @HttpCode(HttpStatus.OK)
  approve(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('paymentId', ParseUlidPipe) paymentId: string,
  ) {
    return this.payments.approve(
      { userId: user.id, companyId, contractId },
      paymentId,
    );
  }

  @Post('payments/:paymentId/reject')
  @HttpCode(HttpStatus.OK)
  reject(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('paymentId', ParseUlidPipe) paymentId: string,
    @Body() body: RejectPaymentRequestDto,
  ) {
    return this.payments.reject(
      { userId: user.id, companyId, contractId },
      paymentId,
      body.reason,
    );
  }

  @Post('payments/:paymentId/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('paymentId', ParseUlidPipe) paymentId: string,
  ) {
    return this.payments.cancel(
      { userId: user.id, companyId, contractId },
      paymentId,
    );
  }

  @Post('payments/:paymentId/confirm-receipt')
  @HttpCode(HttpStatus.OK)
  confirmReceipt(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('paymentId', ParseUlidPipe) paymentId: string,
  ) {
    return this.payments.confirmReceipt(
      { userId: user.id, companyId, contractId },
      paymentId,
    );
  }
}
