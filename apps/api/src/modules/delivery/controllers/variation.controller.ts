import {
  Body,
  Controller,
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
import { DocumentService } from '../../cross-cutting/services/document.service';
import type { AuthenticatedUser } from '../../identity/interface/auth-context.interface';
import {
  ContractVariationReasonRequestDto,
  CreateContractVariationRequestDto,
  DecideContractVariationRequestDto,
  ListContractVariationsRequestDto,
  ResubmitContractVariationRequestDto,
  UpdateContractVariationRequestDto,
} from '../dto/variation-request.dto';
import { VariationWorkflowService } from '../services/variation-workflow.service';

/**
 * Contract variations. `contract/variations` is the Project workspace (the
 * Contractor Project Lead raises them, the Client Project Manager decides);
 * `contract/variation-approvals` is the client Company Administrator's
 * second approval. The company and contract come from the headers; the
 * service decides access.
 */
@Controller('contract')
@UseGuards(CompanyContextGuard, ContractContextGuard)
export class VariationController {
  constructor(
    private readonly variations: VariationWorkflowService,
    private readonly documents: DocumentService,
  ) {}

  // --- Project workspace reads -------------------------------------------------

  @Get('variations')
  list(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Query() query: ListContractVariationsRequestDto,
  ) {
    return this.variations.list(
      { userId: user.id, companyId, contractId },
      query,
    );
  }

  @Get('variations/summary')
  summary(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
  ) {
    return this.variations.summary({ userId: user.id, companyId, contractId });
  }

  @Get('variations/:variationId')
  get(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('variationId', ParseUlidPipe) variationId: string,
  ) {
    return this.variations.get(
      { userId: user.id, companyId, contractId },
      variationId,
    );
  }

  @Get('variations/:variationId/history')
  history(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('variationId', ParseUlidPipe) variationId: string,
  ) {
    return this.variations.history(
      { userId: user.id, companyId, contractId },
      variationId,
    );
  }

  // --- Contractor Project Lead -------------------------------------------------

  @Post('variations')
  create(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Body() body: CreateContractVariationRequestDto,
  ) {
    return this.variations.create(
      { userId: user.id, companyId, contractId },
      body,
    );
  }

  @Patch('variations/:variationId')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('variationId', ParseUlidPipe) variationId: string,
    @Body() body: UpdateContractVariationRequestDto,
  ) {
    return this.variations.update(
      { userId: user.id, companyId, contractId },
      variationId,
      body,
    );
  }

  @Post('variations/:variationId/submit')
  @HttpCode(HttpStatus.OK)
  submit(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('variationId', ParseUlidPipe) variationId: string,
  ) {
    return this.variations.submit(
      { userId: user.id, companyId, contractId },
      variationId,
    );
  }

  @Post('variations/:variationId/resubmit')
  @HttpCode(HttpStatus.OK)
  resubmit(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('variationId', ParseUlidPipe) variationId: string,
    @Body() body: ResubmitContractVariationRequestDto,
  ) {
    return this.variations.resubmit(
      { userId: user.id, companyId, contractId },
      variationId,
      body.response,
    );
  }

  @Post('variations/:variationId/withdraw')
  @HttpCode(HttpStatus.OK)
  withdraw(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('variationId', ParseUlidPipe) variationId: string,
    @Body() body: ContractVariationReasonRequestDto,
  ) {
    return this.variations.withdraw(
      { userId: user.id, companyId, contractId },
      variationId,
      body.reason,
    );
  }

  // --- Client Project Manager ------------------------------------------------

  @Post('variations/:variationId/review')
  @HttpCode(HttpStatus.OK)
  startReview(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('variationId', ParseUlidPipe) variationId: string,
  ) {
    return this.variations.startReview(
      { userId: user.id, companyId, contractId },
      variationId,
    );
  }

  @Post('variations/:variationId/request-information')
  @HttpCode(HttpStatus.OK)
  requestInformation(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('variationId', ParseUlidPipe) variationId: string,
    @Body() body: ContractVariationReasonRequestDto,
  ) {
    return this.variations.requestInformation(
      { userId: user.id, companyId, contractId },
      variationId,
      body.reason,
    );
  }

  @Post('variations/:variationId/decision')
  @HttpCode(HttpStatus.OK)
  decide(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('variationId', ParseUlidPipe) variationId: string,
    @Body() body: DecideContractVariationRequestDto,
  ) {
    return this.variations.decide(
      { userId: user.id, companyId, contractId },
      variationId,
      body,
    );
  }

  // --- Client Company Administrator: second approval ------------------------------

  @Get('variation-approvals')
  listSecondApprovals(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Query() query: ListContractVariationsRequestDto,
  ) {
    return this.variations.listSecondApprovals(
      { userId: user.id, companyId, contractId },
      query,
    );
  }

  @Get('variation-approvals/:variationId')
  getSecondApproval(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('variationId', ParseUlidPipe) variationId: string,
  ) {
    return this.variations.getSecondApproval(
      { userId: user.id, companyId, contractId },
      variationId,
    );
  }

  @Get('variation-approvals/:variationId/history')
  secondApprovalHistory(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('variationId', ParseUlidPipe) variationId: string,
  ) {
    return this.variations.secondApprovalHistory(
      { userId: user.id, companyId, contractId },
      variationId,
    );
  }

  @Post('variation-approvals/:variationId/decision')
  @HttpCode(HttpStatus.OK)
  secondDecision(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('variationId', ParseUlidPipe) variationId: string,
    @Body() body: DecideContractVariationRequestDto,
  ) {
    return this.variations.secondDecision(
      { userId: user.id, companyId, contractId },
      variationId,
      body,
    );
  }

  /** A signed link to one supporting document, for the second approver. */
  @Post('variation-approvals/:variationId/evidence/:evidenceId/download-url')
  @HttpCode(HttpStatus.OK)
  async secondApprovalEvidence(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @CurrentContractId() contractId: string,
    @Param('variationId', ParseUlidPipe) variationId: string,
    @Param('evidenceId', ParseUlidPipe) evidenceId: string,
  ) {
    const { scope, documentId, documentVersionId } =
      await this.variations.secondApprovalEvidence(
        { userId: user.id, companyId, contractId },
        variationId,
        evidenceId,
      );
    return this.documents.createAttachedDownloadUrl(
      scope,
      { userId: user.id, companyId: scope.companyId },
      documentId,
      documentVersionId,
    );
  }
}
