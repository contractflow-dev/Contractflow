import {
  EContractVariationCategory,
  EContractVariationStatus,
  EVariationDecision,
  ULID_PATTERN,
  type ContractVariationEvidenceReference,
  type ContractVariationListQuery,
  type ContractVariationReasonRequest,
  type CreateContractVariationRequest,
  type DecideContractVariationRequest,
  type ResubmitContractVariationRequest,
  type UpdateContractVariationRequest,
} from '@contractflow/contracts-schema';
import { PartialType } from '@nestjs/mapped-types';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { IsMinorAmount } from '../../../common/dto/minor-amount.validation';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const ULID_MESSAGE = 'each id must be a ULID';

export class ContractVariationEvidenceReferenceDto implements ContractVariationEvidenceReference {
  @Matches(ULID_PATTERN, { message: 'documentId must be a ULID' })
  documentId!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 500)
  caption?: string | null;
}

/** A variation draft: Contractor Project Lead. */
export class CreateContractVariationRequestDto implements CreateContractVariationRequest {
  @Transform(trim)
  @IsString()
  @Length(1, 255)
  title!: string;

  @Transform(trim)
  @IsString()
  @Length(1, 10_000)
  description!: string;

  @Transform(trim)
  @IsString()
  @Length(1, 10_000)
  justification!: string;

  @IsEnum(EContractVariationCategory)
  category!: EContractVariationCategory;

  /** Signed: a reduction is negative. */
  @IsMinorAmount('any')
  amountDeltaMinor!: string;

  /** Signed calendar days, within ten years either way. */
  @IsInt()
  @Min(-3650)
  @Max(3650)
  timeAdjustmentDays!: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 10_000)
  scopeImpact?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 10_000)
  scheduleImpact?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @Matches(ULID_PATTERN, { each: true, message: ULID_MESSAGE })
  affectedStageIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @Matches(ULID_PATTERN, { each: true, message: ULID_MESSAGE })
  affectedMilestoneIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ContractVariationEvidenceReferenceDto)
  evidence?: ContractVariationEvidenceReferenceDto[];

  @IsOptional()
  @Matches(ULID_PATTERN, { message: 'supersedesVariationId must be a ULID' })
  supersedesVariationId?: string | null;
}

export class UpdateContractVariationRequestDto
  extends PartialType(CreateContractVariationRequestDto)
  implements UpdateContractVariationRequest {}

export class ContractVariationReasonRequestDto implements ContractVariationReasonRequest {
  @Transform(trim)
  @IsString()
  @Length(1, 2000)
  reason!: string;
}

export class ResubmitContractVariationRequestDto implements ResubmitContractVariationRequest {
  @Transform(trim)
  @IsString()
  @Length(1, 2000)
  response!: string;
}

export class DecideContractVariationRequestDto implements DecideContractVariationRequest {
  @IsEnum(EVariationDecision)
  decision!: EVariationDecision;

  @Transform(trim)
  @IsString()
  @Length(1, 2000)
  reason!: string;
}

export class ListContractVariationsRequestDto
  extends PaginationQueryDto
  implements ContractVariationListQuery
{
  @IsOptional()
  @IsEnum(EContractVariationStatus)
  status?: EContractVariationStatus;

  @IsOptional()
  @IsEnum(EContractVariationCategory)
  category?: EContractVariationCategory;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 100)
  search?: string;

  @IsOptional()
  @IsIn(['newest', 'oldest', 'reference', 'amount'])
  sort?: 'newest' | 'oldest' | 'reference' | 'amount';
}
