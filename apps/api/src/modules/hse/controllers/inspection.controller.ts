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
  CompleteHseCorrectiveActionRequestDto,
  HseReasonRequestDto,
  RaiseHseCorrectiveActionRequestDto,
} from '../dto/incident-request.dto';
import {
  CompleteHseInspectionRequestDto,
  HseInspectionFindingInputDto,
  ListHseInspectionsRequestDto,
  ScheduleHseInspectionRequestDto,
  UpdateHseInspectionRequestDto,
} from '../dto/inspection-request.dto';
import type { IncidentCaller } from '../services/incident.service';
import { InspectionService } from '../services/inspection.service';

const caller = (
  user: AuthenticatedUser,
  companyId: string,
  contractId: string,
): IncidentCaller => ({ userId: user.id, companyId, contractId });

const Id = (name: string) => Param(name, ParseUlidPipe);

/**
 * HSE inspections, their findings and the findings' corrective actions.
 * Either side's HSE roles run their own inspections; the other side reads
 * them once completed. The company and contract come from the headers;
 * the service decides.
 */
@Controller('contract/hse/inspections')
@UseGuards(CompanyContextGuard, ContractContextGuard)
export class InspectionController {
  constructor(private readonly inspections: InspectionService) {}

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Query() query: ListHseInspectionsRequestDto,
  ) {
    return this.inspections.list(caller(user, companyId, contractId), query);
  }

  @Get(':inspectionId')
  get(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Id('inspectionId') inspectionId: string,
  ) {
    return this.inspections.get(
      caller(user, companyId, contractId),
      inspectionId,
    );
  }

  @Post()
  schedule(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Body() body: ScheduleHseInspectionRequestDto,
  ) {
    return this.inspections.schedule(caller(user, companyId, contractId), body);
  }

  @Patch(':inspectionId')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Id('inspectionId') inspectionId: string,
    @Body() body: UpdateHseInspectionRequestDto,
  ) {
    return this.inspections.update(
      caller(user, companyId, contractId),
      inspectionId,
      body,
    );
  }

  @Post(':inspectionId/start')
  @HttpCode(HttpStatus.OK)
  start(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Id('inspectionId') inspectionId: string,
  ) {
    return this.inspections.start(
      caller(user, companyId, contractId),
      inspectionId,
    );
  }

  @Post(':inspectionId/complete')
  @HttpCode(HttpStatus.OK)
  complete(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Id('inspectionId') inspectionId: string,
    @Body() body: CompleteHseInspectionRequestDto,
  ) {
    return this.inspections.complete(
      caller(user, companyId, contractId),
      inspectionId,
      body,
    );
  }

  @Post(':inspectionId/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Id('inspectionId') inspectionId: string,
    @Body() body: HseReasonRequestDto,
  ) {
    return this.inspections.cancel(
      caller(user, companyId, contractId),
      inspectionId,
      body.reason,
    );
  }

  @Post(':inspectionId/findings')
  addFinding(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Id('inspectionId') inspectionId: string,
    @Body() body: HseInspectionFindingInputDto,
  ) {
    return this.inspections.addFinding(
      caller(user, companyId, contractId),
      inspectionId,
      body,
    );
  }

  @Patch(':inspectionId/findings/:findingId')
  updateFinding(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Id('inspectionId') inspectionId: string,
    @Id('findingId') findingId: string,
    @Body() body: HseInspectionFindingInputDto,
  ) {
    return this.inspections.updateFinding(
      caller(user, companyId, contractId),
      inspectionId,
      findingId,
      body,
    );
  }

  @Delete(':inspectionId/findings/:findingId')
  removeFinding(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Id('inspectionId') inspectionId: string,
    @Id('findingId') findingId: string,
  ) {
    return this.inspections.removeFinding(
      caller(user, companyId, contractId),
      inspectionId,
      findingId,
    );
  }

  @Post(':inspectionId/findings/:findingId/actions')
  raiseAction(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Id('inspectionId') inspectionId: string,
    @Id('findingId') findingId: string,
    @Body() body: RaiseHseCorrectiveActionRequestDto,
  ) {
    return this.inspections.raiseAction(
      caller(user, companyId, contractId),
      inspectionId,
      findingId,
      body,
    );
  }

  @Post(':inspectionId/actions/:actionId/complete')
  @HttpCode(HttpStatus.OK)
  completeAction(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Id('inspectionId') inspectionId: string,
    @Id('actionId') actionId: string,
    @Body() body: CompleteHseCorrectiveActionRequestDto,
  ) {
    return this.inspections.completeAction(
      caller(user, companyId, contractId),
      inspectionId,
      actionId,
      body.note,
    );
  }

  @Post(':inspectionId/actions/:actionId/cancel')
  @HttpCode(HttpStatus.OK)
  cancelAction(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Id('inspectionId') inspectionId: string,
    @Id('actionId') actionId: string,
    @Body() body: HseReasonRequestDto,
  ) {
    return this.inspections.cancelAction(
      caller(user, companyId, contractId),
      inspectionId,
      actionId,
      body.reason,
    );
  }

  @Post(':inspectionId/actions/:actionId/verify')
  @HttpCode(HttpStatus.OK)
  verifyAction(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Id('inspectionId') inspectionId: string,
    @Id('actionId') actionId: string,
  ) {
    return this.inspections.verifyAction(
      caller(user, companyId, contractId),
      inspectionId,
      actionId,
    );
  }

  @Post(':inspectionId/actions/:actionId/return')
  @HttpCode(HttpStatus.OK)
  returnAction(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Id('inspectionId') inspectionId: string,
    @Id('actionId') actionId: string,
    @Body() body: HseReasonRequestDto,
  ) {
    return this.inspections.returnAction(
      caller(user, companyId, contractId),
      inspectionId,
      actionId,
      body.reason,
    );
  }
}
