import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { CurrentCompanyId } from '../../../common/decorators/current-company-id.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { CompanyContextGuard } from '../../../common/guards/company-context.guard';
import { ContractContextGuard } from '../../../common/guards/contract-context.guard';
import { CurrentContractId } from '../../../common/decorators/current-contract-id.decorator';
import type { AuthenticatedUser } from '../../identity/interface/auth-context.interface';
import { HseService } from '../services/hse.service';
import { ParseUlidPipe } from '../../../common/pipes/parse-ulid.pipe';

/**
 * HSE inspections, read only until they get their own workflow. Incidents
 * and corrective actions are `IncidentController`.
 */
@Controller('contract/hse')
@UseGuards(CompanyContextGuard, ContractContextGuard)
export class HseController {
  constructor(private readonly hse: HseService) {}

  @Get('inspections')
  listInspections(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.hse.inspections.list(user.id, companyId, contractId, query);
  }

  @Get('inspections/:inspectionId')
  getInspection(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('inspectionId', ParseUlidPipe) inspectionId: string,
  ) {
    return this.hse.inspections.get(
      user.id,
      companyId,
      contractId,
      inspectionId,
    );
  }
}
