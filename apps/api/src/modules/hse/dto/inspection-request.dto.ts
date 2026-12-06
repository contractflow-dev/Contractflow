import {
  EHseInspectionResult,
  EHseInspectionRiskLevel,
  EHseInspectionStatus,
  EHseInspectionType,
  EHseOverallResult,
  ULID_PATTERN,
  type CompleteHseInspectionRequest,
  type HseInspectionFindingInput,
  type HseInspectionListQuery,
  type ScheduleHseInspectionRequest,
  type UpdateHseInspectionRequest,
} from '@contractflow/contracts-schema';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class ScheduleHseInspectionRequestDto implements ScheduleHseInspectionRequest {
  @Matches(ULID_PATTERN, { message: 'contractSiteId must be a ULID' })
  contractSiteId!: string;

  @IsEnum(EHseInspectionType)
  inspectionType!: EHseInspectionType;

  @Matches(DAY, { message: 'scheduledDate must be YYYY-MM-DD' })
  scheduledDate!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 100)
  externalInspectorFirstName?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 100)
  externalInspectorLastName?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 255)
  externalInspectorOrganization?: string | null;
}

export class UpdateHseInspectionRequestDto implements UpdateHseInspectionRequest {
  @IsOptional()
  @Matches(ULID_PATTERN, { message: 'contractSiteId must be a ULID' })
  contractSiteId?: string;

  @IsOptional()
  @IsEnum(EHseInspectionType)
  inspectionType?: EHseInspectionType;

  @IsOptional()
  @Matches(DAY, { message: 'scheduledDate must be YYYY-MM-DD' })
  scheduledDate?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 100)
  externalInspectorFirstName?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 100)
  externalInspectorLastName?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 255)
  externalInspectorOrganization?: string | null;
}

export class HseInspectionFindingInputDto implements HseInspectionFindingInput {
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  category!: string;

  @Transform(trim)
  @IsString()
  @Length(1, 10_000)
  description!: string;

  @IsEnum(EHseInspectionResult)
  result!: EHseInspectionResult;

  @IsEnum(EHseInspectionRiskLevel)
  riskLevel!: EHseInspectionRiskLevel;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 10_000)
  recommendation?: string | null;
}

export class CompleteHseInspectionRequestDto implements CompleteHseInspectionRequest {
  @IsISO8601({ strict: true })
  conductedAt!: string;

  @IsEnum(EHseOverallResult)
  overallResult!: EHseOverallResult;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000)
  scoreBps?: number | null;

  @Transform(trim)
  @IsString()
  @Length(1, 10_000)
  summary!: string;
}

export class ListHseInspectionsRequestDto
  extends PaginationQueryDto
  implements HseInspectionListQuery
{
  @IsOptional()
  @IsEnum(EHseInspectionStatus)
  status?: EHseInspectionStatus;

  @IsOptional()
  @IsEnum(EHseInspectionType)
  inspectionType?: EHseInspectionType;

  @IsOptional()
  @IsEnum(EHseOverallResult)
  overallResult?: EHseOverallResult;

  @IsOptional()
  @Matches(ULID_PATTERN, { message: 'contractSiteId must be a ULID' })
  contractSiteId?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 40)
  search?: string;
}
