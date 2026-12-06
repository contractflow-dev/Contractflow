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
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { CurrentCompanyId } from '../../../common/decorators/current-company-id.decorator';
import { CurrentContractId } from '../../../common/decorators/current-contract-id.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { CompanyContextGuard } from '../../../common/guards/company-context.guard';
import { ContractContextGuard } from '../../../common/guards/contract-context.guard';
import { ParseUlidPipe } from '../../../common/pipes/parse-ulid.pipe';
import type { AuthenticatedUser } from '../../identity/interface/auth-context.interface';
import {
  AssignContractGroupRequestDto,
  CreateContractGroupRequestDto,
  UpdateContractGroupRequestDto,
} from '../dto/contract-group-request.dto';
import { ContractGroupService } from '../services/contract-group.service';

const GroupId = () => Param('groupId', ParseUlidPipe);

/** The header company's contract groups. The service decides access. */
@Controller('contract-groups')
@UseGuards(CompanyContextGuard)
export class ContractGroupController {
  constructor(private readonly groups: ContractGroupService) {}

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.groups.list({ userId: user.id, companyId }, query);
  }

  @Post()
  create(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @Body() body: CreateContractGroupRequestDto,
  ) {
    return this.groups.create({ userId: user.id, companyId }, body);
  }

  @Patch(':groupId')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @GroupId() groupId: string,
    @Body() body: UpdateContractGroupRequestDto,
  ) {
    return this.groups.update({ userId: user.id, companyId }, groupId, body);
  }

  @Delete(':groupId')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @GroupId() groupId: string,
  ) {
    return this.groups.remove({ userId: user.id, companyId }, groupId);
  }

  @Get(':groupId/overview')
  overview(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @GroupId() groupId: string,
  ) {
    return this.groups.overview({ userId: user.id, companyId }, groupId);
  }

  @Get(':groupId/contracts')
  contracts(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @GroupId() groupId: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.groups.contracts(
      { userId: user.id, companyId },
      groupId,
      query,
    );
  }
}

/** The group the header contract is in, for the header company. */
@Controller('contract/group')
@UseGuards(CompanyContextGuard, ContractContextGuard)
export class ContractGroupMembershipController {
  constructor(private readonly groups: ContractGroupService) {}

  @Get()
  get(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
  ) {
    return this.groups.membership({ userId: user.id, companyId }, contractId);
  }

  @Put()
  assign(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Body() body: AssignContractGroupRequestDto,
  ) {
    return this.groups.assign(
      { userId: user.id, companyId },
      contractId,
      body.groupId,
    );
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  unassign(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
  ) {
    return this.groups.unassign({ userId: user.id, companyId }, contractId);
  }
}
