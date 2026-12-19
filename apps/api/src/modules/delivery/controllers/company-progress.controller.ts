import { Controller, Get, UseGuards } from '@nestjs/common';
import { CurrentCompanyId } from '../../../common/decorators/current-company-id.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { CompanyContextGuard } from '../../../common/guards/company-context.guard';
import type { AuthenticatedUser } from '../../identity/interface/auth-context.interface';
import { CompanyProgressService } from '../services/company-progress.service';

@Controller('company/contract-progress')
@UseGuards(CompanyContextGuard)
export class CompanyProgressController {
  constructor(private readonly progress: CompanyProgressService) {}

  /** The header company's active contracts: work done against the plan. */
  @Get()
  get(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
  ) {
    return this.progress.getProgress(user.id, companyId);
  }
}
