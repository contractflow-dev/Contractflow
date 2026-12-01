import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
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
  CloseHseIncidentRequestDto,
  CompleteHseCorrectiveActionRequestDto,
  HseReasonRequestDto,
  ListHseCorrectiveActionsRequestDto,
  ListHseIncidentsRequestDto,
  RaiseHseCorrectiveActionRequestDto,
  ReportHseIncidentRequestDto,
  SetHseIncidentPeopleRequestDto,
  UpdateHseIncidentRequestDto,
} from '../dto/incident-request.dto';
import {
  IncidentService,
  type IncidentCaller,
} from '../services/incident.service';

const caller = (
  user: AuthenticatedUser,
  companyId: string,
  contractId: string,
): IncidentCaller => ({ userId: user.id, companyId, contractId });

/**
 * HSE incidents and their corrective actions. HSE roles and site staff
 * report; the contractor's HSE role investigates; the client's HSE Manager
 * verifies and closes. The company and contract come from the headers; the
 * service decides.
 */
@Controller('contract/hse')
@UseGuards(CompanyContextGuard, ContractContextGuard)
export class IncidentController {
  constructor(private readonly incidents: IncidentService) {}

  @Get('incidents')
  list(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Query() query: ListHseIncidentsRequestDto,
  ) {
    return this.incidents.list(caller(user, companyId, contractId), query);
  }

  @Get('summary')
  summary(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
  ) {
    return this.incidents.summary(caller(user, companyId, contractId));
  }

  @Get('sites')
  sites(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
  ) {
    return this.incidents.sites(caller(user, companyId, contractId));
  }

  @Get('assignees')
  assignees(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
  ) {
    return this.incidents.assignees(caller(user, companyId, contractId));
  }

  @Get('incidents/:incidentId')
  get(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('incidentId', ParseUlidPipe) incidentId: string,
  ) {
    return this.incidents.get(caller(user, companyId, contractId), incidentId);
  }

  @Post('incidents')
  report(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Body() body: ReportHseIncidentRequestDto,
  ) {
    return this.incidents.report(caller(user, companyId, contractId), body);
  }

  @Post('incidents/:incidentId/investigate')
  @HttpCode(HttpStatus.OK)
  investigate(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('incidentId', ParseUlidPipe) incidentId: string,
  ) {
    return this.incidents.startInvestigation(
      caller(user, companyId, contractId),
      incidentId,
    );
  }

  @Patch('incidents/:incidentId')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('incidentId', ParseUlidPipe) incidentId: string,
    @Body() body: UpdateHseIncidentRequestDto,
  ) {
    return this.incidents.update(
      caller(user, companyId, contractId),
      incidentId,
      body,
    );
  }

  @Put('incidents/:incidentId/people')
  setPeople(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('incidentId', ParseUlidPipe) incidentId: string,
    @Body() body: SetHseIncidentPeopleRequestDto,
  ) {
    return this.incidents.setPeople(
      caller(user, companyId, contractId),
      incidentId,
      body.people,
    );
  }

  @Post('incidents/:incidentId/submit')
  @HttpCode(HttpStatus.OK)
  submit(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('incidentId', ParseUlidPipe) incidentId: string,
  ) {
    return this.incidents.submitForClosure(
      caller(user, companyId, contractId),
      incidentId,
    );
  }

  @Post('incidents/:incidentId/return')
  @HttpCode(HttpStatus.OK)
  returnIncident(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('incidentId', ParseUlidPipe) incidentId: string,
    @Body() body: HseReasonRequestDto,
  ) {
    return this.incidents.returnIncident(
      caller(user, companyId, contractId),
      incidentId,
      body.reason,
    );
  }

  @Post('incidents/:incidentId/close')
  @HttpCode(HttpStatus.OK)
  close(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('incidentId', ParseUlidPipe) incidentId: string,
    @Body() body: CloseHseIncidentRequestDto,
  ) {
    return this.incidents.close(
      caller(user, companyId, contractId),
      incidentId,
      body.note,
    );
  }

  @Post('incidents/:incidentId/actions')
  raiseAction(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('incidentId', ParseUlidPipe) incidentId: string,
    @Body() body: RaiseHseCorrectiveActionRequestDto,
  ) {
    return this.incidents.raiseAction(
      caller(user, companyId, contractId),
      incidentId,
      body,
    );
  }

  @Get('corrective-actions')
  listActions(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Query() query: ListHseCorrectiveActionsRequestDto,
  ) {
    return this.incidents.listActions(
      caller(user, companyId, contractId),
      query,
    );
  }

  @Get('corrective-actions/:actionId')
  getAction(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('actionId', ParseUlidPipe) actionId: string,
  ) {
    return this.incidents.getAction(
      caller(user, companyId, contractId),
      actionId,
    );
  }

  @Post('corrective-actions/:actionId/complete')
  @HttpCode(HttpStatus.OK)
  complete(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('actionId', ParseUlidPipe) actionId: string,
    @Body() body: CompleteHseCorrectiveActionRequestDto,
  ) {
    return this.incidents.completeAction(
      caller(user, companyId, contractId),
      actionId,
      body.note,
    );
  }

  @Post('corrective-actions/:actionId/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('actionId', ParseUlidPipe) actionId: string,
    @Body() body: HseReasonRequestDto,
  ) {
    return this.incidents.cancelAction(
      caller(user, companyId, contractId),
      actionId,
      body.reason,
    );
  }

  @Post('corrective-actions/:actionId/verify')
  @HttpCode(HttpStatus.OK)
  verify(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('actionId', ParseUlidPipe) actionId: string,
  ) {
    return this.incidents.verifyAction(
      caller(user, companyId, contractId),
      actionId,
    );
  }

  @Post('corrective-actions/:actionId/return')
  @HttpCode(HttpStatus.OK)
  returnAction(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('actionId', ParseUlidPipe) actionId: string,
    @Body() body: HseReasonRequestDto,
  ) {
    return this.incidents.returnAction(
      caller(user, companyId, contractId),
      actionId,
      body.reason,
    );
  }
}
