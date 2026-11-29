import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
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
  CertifyInvoiceRequestDto,
  CreateInvoiceRequestDto,
  ListInvoicesRequestDto,
  RejectInvoiceRequestDto,
  UpdateInvoiceRequestDto,
} from '../dto/invoice-request.dto';
import { InvoiceService } from '../services/invoice.service';

/**
 * Invoices, Finance workspace. The contractor's finance role drafts and
 * submits; the client's finance role certifies or rejects. The company and
 * contract come from the headers; the service decides.
 */
@Controller('contract')
@UseGuards(CompanyContextGuard, ContractContextGuard)
export class InvoiceController {
  constructor(private readonly invoices: InvoiceService) {}

  @Get('invoices')
  list(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Query() query: ListInvoicesRequestDto,
  ) {
    return this.invoices.list(
      { userId: user.id, companyId, contractId },
      query,
    );
  }

  @Get('invoices/summary')
  summary(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
  ) {
    return this.invoices.summary({ userId: user.id, companyId, contractId });
  }

  @Get('invoices/billable-milestones')
  billableMilestones(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
  ) {
    return this.invoices.billableMilestones({
      userId: user.id,
      companyId,
      contractId,
    });
  }

  @Get('invoices/:invoiceId')
  get(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('invoiceId', ParseUlidPipe) invoiceId: string,
  ) {
    return this.invoices.get(
      { userId: user.id, companyId, contractId },
      invoiceId,
    );
  }

  @Post('invoices')
  create(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Body() body: CreateInvoiceRequestDto,
  ) {
    return this.invoices.create(
      { userId: user.id, companyId, contractId },
      body,
    );
  }

  @Patch('invoices/:invoiceId')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('invoiceId', ParseUlidPipe) invoiceId: string,
    @Body() body: UpdateInvoiceRequestDto,
  ) {
    return this.invoices.update(
      { userId: user.id, companyId, contractId },
      invoiceId,
      body,
    );
  }

  @Post('invoices/:invoiceId/submit')
  @HttpCode(HttpStatus.OK)
  submit(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('invoiceId', ParseUlidPipe) invoiceId: string,
  ) {
    return this.invoices.submit(
      { userId: user.id, companyId, contractId },
      invoiceId,
    );
  }

  @Delete('invoices/:invoiceId')
  @HttpCode(HttpStatus.NO_CONTENT)
  discard(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('invoiceId', ParseUlidPipe) invoiceId: string,
  ) {
    return this.invoices.discard(
      { userId: user.id, companyId, contractId },
      invoiceId,
    );
  }

  @Post('invoices/:invoiceId/certify')
  @HttpCode(HttpStatus.OK)
  certify(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('invoiceId', ParseUlidPipe) invoiceId: string,
    @Body() body: CertifyInvoiceRequestDto,
  ) {
    return this.invoices.certify(
      { userId: user.id, companyId, contractId },
      invoiceId,
      body.note,
    );
  }

  @Post('invoices/:invoiceId/reject')
  @HttpCode(HttpStatus.OK)
  reject(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('invoiceId', ParseUlidPipe) invoiceId: string,
    @Body() body: RejectInvoiceRequestDto,
  ) {
    return this.invoices.reject(
      { userId: user.id, companyId, contractId },
      invoiceId,
      body.reason,
    );
  }
}
