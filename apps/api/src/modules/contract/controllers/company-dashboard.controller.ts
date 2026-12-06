import { Controller, Get, UseGuards } from '@nestjs/common';
import { CurrentCompanyId } from '../../../common/decorators/current-company-id.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { CompanyContextGuard } from '../../../common/guards/company-context.guard';
import type { AuthenticatedUser } from '../../identity/interface/auth-context.interface';
import { CompanyDashboardService } from '../services/company-dashboard.service';

@Controller()
export class CompanyDashboardController {
  constructor(private readonly dashboard: CompanyDashboardService) {}

  @Get('company/dashboard')
  @UseGuards(CompanyContextGuard)
  getDashboard(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
  ) {
    return this.dashboard.getDashboard(user.id, companyId);
  }
}
