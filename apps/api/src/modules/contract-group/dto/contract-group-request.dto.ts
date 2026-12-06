import {
  CONTRACT_GROUP_DESCRIPTION_MAX_LENGTH,
  CONTRACT_GROUP_NAME_MAX_LENGTH,
  ULID_PATTERN,
  type AssignContractGroupRequest,
  type CreateContractGroupRequest,
  type UpdateContractGroupRequest,
} from '@contractflow/contracts-schema';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length, Matches } from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
/** A blank description is stored as none. */
const trimToNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;

export class CreateContractGroupRequestDto implements CreateContractGroupRequest {
  @Transform(trim)
  @IsString()
  @Length(1, CONTRACT_GROUP_NAME_MAX_LENGTH)
  name!: string;

  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @Length(1, CONTRACT_GROUP_DESCRIPTION_MAX_LENGTH)
  description?: string | null;
}

export class UpdateContractGroupRequestDto implements UpdateContractGroupRequest {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, CONTRACT_GROUP_NAME_MAX_LENGTH)
  name?: string;

  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @Length(1, CONTRACT_GROUP_DESCRIPTION_MAX_LENGTH)
  description?: string | null;
}

export class AssignContractGroupRequestDto implements AssignContractGroupRequest {
  @Matches(ULID_PATTERN, { message: 'groupId must be a ULID' })
  groupId!: string;
}
