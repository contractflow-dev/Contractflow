import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsOptional,
  Matches,
  MaxLength,
} from 'class-validator';
import {
  EContractSortField,
  EContractStatus,
  EContractType,
  ESortOrder,
  ULID_PATTERN,
} from '@contractflow/contracts-schema';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class ListContractsRequestDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @Transform(({ value }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  includeDeleted = false;

  /** Narrows the list to contracts the user has an active role on. */
  @IsOptional()
  @Transform(({ value }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  assignedToMe = false;

  @IsOptional()
  @IsEnum(EContractStatus)
  status?: EContractStatus;

  @IsOptional()
  @IsEnum(EContractType)
  contractType?: EContractType;

  @IsOptional()
  @IsEnum(EContractSortField)
  sortBy?: EContractSortField;

  @IsOptional()
  @IsEnum(ESortOrder)
  sortOrder?: ESortOrder;
}

export class ListContractStatusHistoryRequestDto extends PaginationQueryDto {
  @IsOptional()
  @IsDateString()
  fromDate?: string;

  @IsOptional()
  @IsDateString()
  toDate?: string;

  @IsOptional()
  @IsEnum(EContractStatus)
  status?: EContractStatus;

  @IsOptional()
  @Matches(ULID_PATTERN)
  userId?: string;
}
