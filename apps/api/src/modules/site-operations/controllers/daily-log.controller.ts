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
  CorrectSiteDailyLogRequestDto,
  CreateSiteDailyLogRequestDto,
  ListSiteDailyLogsRequestDto,
  SiteDailyLogCalendarRequestDto,
  SiteDailyLogCopyForwardRequestDto,
  UpdateSiteDailyLogRequestDto,
} from '../dto/daily-log-request.dto';
import { DailyLogService } from '../services/daily-log.service';

/**
 * Daily site logs, Project workspace. The contractor's Project Lead or Site
 * Supervisor writes and submits them; both parties' Project roles read
 * them. The company and contract come from the headers; the service decides.
 */
@Controller('contract')
@UseGuards(CompanyContextGuard, ContractContextGuard)
export class DailyLogController {
  constructor(private readonly logs: DailyLogService) {}

  @Get('daily-logs')
  list(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Query() query: ListSiteDailyLogsRequestDto,
  ) {
    return this.logs.list({ userId: user.id, companyId, contractId }, query);
  }

  @Get('daily-logs/calendar')
  calendar(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Query() query: SiteDailyLogCalendarRequestDto,
  ) {
    return this.logs.calendar(
      { userId: user.id, companyId, contractId },
      query,
    );
  }

  @Get('daily-logs/copy-forward')
  copyForward(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Query() query: SiteDailyLogCopyForwardRequestDto,
  ) {
    return this.logs.copyForward(
      { userId: user.id, companyId, contractId },
      query,
    );
  }

  @Get('daily-logs/:logId')
  get(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('logId', ParseUlidPipe) logId: string,
  ) {
    return this.logs.get({ userId: user.id, companyId, contractId }, logId);
  }

  @Post('daily-logs')
  create(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Body() body: CreateSiteDailyLogRequestDto,
  ) {
    return this.logs.create({ userId: user.id, companyId, contractId }, body);
  }

  @Patch('daily-logs/:logId')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('logId', ParseUlidPipe) logId: string,
    @Body() body: UpdateSiteDailyLogRequestDto,
  ) {
    return this.logs.update(
      { userId: user.id, companyId, contractId },
      logId,
      body,
    );
  }

  @Post('daily-logs/:logId/submit')
  @HttpCode(HttpStatus.OK)
  submit(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('logId', ParseUlidPipe) logId: string,
  ) {
    return this.logs.submit({ userId: user.id, companyId, contractId }, logId);
  }

  @Post('daily-logs/:logId/corrections')
  startCorrection(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('logId', ParseUlidPipe) logId: string,
    @Body() body: CorrectSiteDailyLogRequestDto,
  ) {
    return this.logs.startCorrection(
      { userId: user.id, companyId, contractId },
      logId,
      body.reason,
    );
  }

  /** Discards a draft; a submitted log can't be deleted. */
  @Delete('daily-logs/:logId')
  @HttpCode(HttpStatus.NO_CONTENT)
  discard(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('logId', ParseUlidPipe) logId: string,
  ) {
    return this.logs.discard({ userId: user.id, companyId, contractId }, logId);
  }
}
