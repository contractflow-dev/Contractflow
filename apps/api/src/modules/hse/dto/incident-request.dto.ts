import {
  EHseActionStatus,
  EHseCorrectiveActionPriority,
  EHseIncidentPersonInvolvement,
  EHseIncidentStatus,
  EHseIncidentType,
  EHseSeverity,
  ULID_PATTERN,
  type CloseHseIncidentRequest,
  type CompleteHseCorrectiveActionRequest,
  type HseCorrectiveActionListQuery,
  type HseIncidentListQuery,
  type HseIncidentPersonInput,
  type HseReasonRequest,
  type RaiseHseCorrectiveActionRequest,
  type ReportHseIncidentRequest,
  type SetHseIncidentPeopleRequest,
  type UpdateHseIncidentRequest,
} from '@contractflow/contracts-schema';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsISO8601,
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
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class ReportHseIncidentRequestDto implements ReportHseIncidentRequest {
  @Matches(ULID_PATTERN, { message: 'contractSiteId must be a ULID' })
  contractSiteId!: string;

  @IsEnum(EHseIncidentType)
  incidentType!: EHseIncidentType;

  @IsEnum(EHseSeverity)
  severity!: EHseSeverity;

  @IsISO8601({ strict: true })
  occurredAt!: string;

  @Transform(trim)
  @IsString()
  @Length(1, 255)
  locationDetail!: string;

  @Transform(trim)
  @IsString()
  @Length(1, 10_000)
  description!: string;

  @Transform(trim)
  @IsString()
  @Length(0, 10_000)
  immediateActionTaken!: string;

  @IsOptional()
  @IsBoolean()
  isNotifiable?: boolean;
}

export class UpdateHseIncidentRequestDto implements UpdateHseIncidentRequest {
  @IsOptional()
  @IsEnum(EHseIncidentType)
  incidentType?: EHseIncidentType;

  @IsOptional()
  @IsEnum(EHseSeverity)
  severity?: EHseSeverity;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 255)
  locationDetail?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 10_000)
  description?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 10_000)
  immediateActionTaken?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 10_000)
  rootCause?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 10_000)
  investigationSummary?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3650)
  lostTimeDays?: number;

  @IsOptional()
  @IsMinorAmount('non-negative')
  estimatedCostMinor?: string | null;

  @IsOptional()
  @IsBoolean()
  isNotifiable?: boolean;

  @IsOptional()
  @IsISO8601({ strict: true })
  authorityNotifiedAt?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 255)
  authorityName?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 100)
  authorityReference?: string | null;
}

export class HseIncidentPersonInputDto implements HseIncidentPersonInput {
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  firstName!: string;

  @Transform(trim)
  @IsString()
  @Length(1, 100)
  lastName!: string;

  @IsEnum(EHseIncidentPersonInvolvement)
  involvement!: EHseIncidentPersonInvolvement;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 255)
  employerName?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 150)
  jobTitle?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 5000)
  injuryDescription?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 100)
  bodyPartAffected?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 5000)
  treatmentGiven?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 10_000)
  statement?: string | null;
}

export class SetHseIncidentPeopleRequestDto implements SetHseIncidentPeopleRequest {
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => HseIncidentPersonInputDto)
  people!: HseIncidentPersonInputDto[];
}

export class CloseHseIncidentRequestDto implements CloseHseIncidentRequest {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 2000)
  note?: string | null;
}

export class HseReasonRequestDto implements HseReasonRequest {
  @Transform(trim)
  @IsString()
  @Length(1, 2000)
  reason!: string;
}

export class RaiseHseCorrectiveActionRequestDto implements RaiseHseCorrectiveActionRequest {
  @Transform(trim)
  @IsString()
  @Length(1, 5000)
  description!: string;

  @IsEnum(EHseCorrectiveActionPriority)
  priority!: EHseCorrectiveActionPriority;

  @Matches(DAY, { message: 'dueDate must be YYYY-MM-DD' })
  dueDate!: string;

  @Matches(ULID_PATTERN, { message: 'assignedToCompanyUserId must be a ULID' })
  assignedToCompanyUserId!: string;
}

export class CompleteHseCorrectiveActionRequestDto implements CompleteHseCorrectiveActionRequest {
  @Transform(trim)
  @IsString()
  @Length(1, 2000)
  note!: string;
}

export class ListHseIncidentsRequestDto
  extends PaginationQueryDto
  implements HseIncidentListQuery
{
  @IsOptional()
  @IsEnum(EHseIncidentStatus)
  status?: EHseIncidentStatus;

  @IsOptional()
  @IsEnum(EHseSeverity)
  severity?: EHseSeverity;

  @IsOptional()
  @Matches(ULID_PATTERN, { message: 'contractSiteId must be a ULID' })
  contractSiteId?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 40)
  search?: string;
}

export class ListHseCorrectiveActionsRequestDto
  extends PaginationQueryDto
  implements HseCorrectiveActionListQuery
{
  @IsOptional()
  @IsEnum(EHseActionStatus)
  status?: EHseActionStatus;

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  overdue?: boolean;
}
