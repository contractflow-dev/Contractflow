import {
  EEquipmentCondition,
  ESiteDailyLogStatus,
  EWeatherCondition,
  ULID_PATTERN,
  type CorrectSiteDailyLogRequest,
  type CreateSiteDailyLogRequest,
  type SiteDailyLogAttachmentReference,
  type SiteDailyLogEquipmentLine,
  type SiteDailyLogLabourLine,
  type SiteDailyLogListQuery,
  type SiteDailyLogVisitorLine,
  type UpdateSiteDailyLogRequest,
} from '@contractflow/contracts-schema';
import { OmitType, PartialType } from '@nestjs/mapped-types';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const MINUTES_IN_DAY = 1440;

export class SiteDailyLogLabourLineDto implements SiteDailyLogLabourLine {
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  trade!: string;

  @IsInt()
  @Min(1)
  @Max(10_000)
  workerCount!: number;

  /** Per worker. */
  @IsInt()
  @Min(0)
  @Max(MINUTES_IN_DAY)
  minutesWorked!: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 2000)
  remarks!: string | null;
}

export class SiteDailyLogEquipmentLineDto implements SiteDailyLogEquipmentLine {
  @Transform(trim)
  @IsString()
  @Length(1, 150)
  equipmentName!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 60)
  equipmentTag!: string | null;

  @IsInt()
  @Min(1)
  @Max(10_000)
  quantity!: number;

  @IsInt()
  @Min(0)
  @Max(MINUTES_IN_DAY)
  minutesOperated!: number;

  @IsInt()
  @Min(0)
  @Max(MINUTES_IN_DAY)
  minutesIdle!: number;

  @IsEnum(EEquipmentCondition)
  condition!: EEquipmentCondition;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 2000)
  remarks!: string | null;
}

export class SiteDailyLogVisitorLineDto implements SiteDailyLogVisitorLine {
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  firstName!: string;

  @Transform(trim)
  @IsString()
  @Length(1, 100)
  lastName!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 255)
  organization!: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 255)
  purpose!: string | null;

  @Matches(TIME, { message: 'timeIn must be HH:MM' })
  timeIn!: string;

  @IsOptional()
  @Matches(TIME, { message: 'timeOut must be HH:MM' })
  timeOut!: string | null;
}

export class SiteDailyLogAttachmentReferenceDto implements SiteDailyLogAttachmentReference {
  @Matches(ULID_PATTERN, { message: 'documentId must be a ULID' })
  documentId!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 500)
  caption?: string | null;
}

export class CreateSiteDailyLogRequestDto implements CreateSiteDailyLogRequest {
  @Matches(ULID_PATTERN, { message: 'contractSiteId must be a ULID' })
  contractSiteId!: string;

  @Matches(DAY, { message: 'logDate must be YYYY-MM-DD' })
  logDate!: string;

  @IsEnum(EWeatherCondition)
  weatherCondition!: EWeatherCondition;

  @IsOptional()
  @IsInt()
  @Min(-60)
  @Max(70)
  temperatureCelsius?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MINUTES_IN_DAY)
  weatherDelayMinutes?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MINUTES_IN_DAY)
  delayMinutes?: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 5000)
  delayCause?: string | null;

  @Transform(trim)
  @IsString()
  @Length(1, 10_000)
  workPerformed!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 10_000)
  workPlannedNext?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 10_000)
  issuesAndDelays?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SiteDailyLogLabourLineDto)
  labour?: SiteDailyLogLabourLineDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SiteDailyLogEquipmentLineDto)
  equipment?: SiteDailyLogEquipmentLineDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SiteDailyLogVisitorLineDto)
  visitors?: SiteDailyLogVisitorLineDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => SiteDailyLogAttachmentReferenceDto)
  attachments?: SiteDailyLogAttachmentReferenceDto[];
}

export class UpdateSiteDailyLogRequestDto
  extends PartialType(
    OmitType(CreateSiteDailyLogRequestDto, [
      'contractSiteId',
      'logDate',
    ] as const),
  )
  implements UpdateSiteDailyLogRequest {}

export class CorrectSiteDailyLogRequestDto implements CorrectSiteDailyLogRequest {
  @Transform(trim)
  @IsString()
  @Length(1, 2000)
  reason!: string;
}

export class ListSiteDailyLogsRequestDto
  extends PaginationQueryDto
  implements SiteDailyLogListQuery
{
  @IsOptional()
  @Matches(ULID_PATTERN, { message: 'contractSiteId must be a ULID' })
  contractSiteId?: string;

  @IsOptional()
  @IsEnum(ESiteDailyLogStatus)
  status?: ESiteDailyLogStatus;

  @IsOptional()
  @Matches(DAY, { message: 'fromDay must be YYYY-MM-DD' })
  fromDay?: string;

  @IsOptional()
  @Matches(DAY, { message: 'toDay must be YYYY-MM-DD' })
  toDay?: string;

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  includeSuperseded?: boolean;
}

export class SiteDailyLogCalendarRequestDto {
  @Matches(DAY, { message: 'fromDay must be YYYY-MM-DD' })
  fromDay!: string;

  @Matches(DAY, { message: 'toDay must be YYYY-MM-DD' })
  toDay!: string;

  @IsOptional()
  @Matches(ULID_PATTERN, { message: 'contractSiteId must be a ULID' })
  contractSiteId?: string;
}

export class SiteDailyLogCopyForwardRequestDto {
  @Matches(ULID_PATTERN, { message: 'contractSiteId must be a ULID' })
  contractSiteId!: string;

  @Matches(DAY, { message: 'logDate must be YYYY-MM-DD' })
  logDate!: string;
}
