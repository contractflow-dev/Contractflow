import {
  EInvoiceStatus,
  EInvoiceType,
  ULID_PATTERN,
  type CertifyInvoiceRequest,
  type CreateInvoiceRequest,
  type InvoiceAttachmentReference,
  type InvoiceLineInput,
  type InvoiceListQuery,
  type RejectInvoiceRequest,
  type UpdateInvoiceRequest,
} from '@contractflow/contracts-schema';
import { OmitType, PartialType } from '@nestjs/mapped-types';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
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
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class InvoiceLineInputDto implements InvoiceLineInput {
  @Matches(ULID_PATTERN, { message: 'milestoneId must be a ULID' })
  milestoneId!: string;

  @IsMinorAmount('positive')
  amountMinor!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 500)
  description?: string | null;
}

export class InvoiceAttachmentReferenceDto implements InvoiceAttachmentReference {
  @Matches(ULID_PATTERN, { message: 'documentId must be a ULID' })
  documentId!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 500)
  caption?: string | null;
}

export class CreateInvoiceRequestDto implements CreateInvoiceRequest {
  @IsIn([EInvoiceType.INTERIM, EInvoiceType.FINAL])
  invoiceType!: EInvoiceType.INTERIM | EInvoiceType.FINAL;

  @Matches(DAY, { message: 'periodStart must be YYYY-MM-DD' })
  periodStart!: string;

  @Matches(DAY, { message: 'periodEnd must be YYYY-MM-DD' })
  periodEnd!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000)
  vatRateBps?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000)
  withholdingTaxRateBps?: number;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => InvoiceLineInputDto)
  lines!: InvoiceLineInputDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => InvoiceAttachmentReferenceDto)
  attachments?: InvoiceAttachmentReferenceDto[];

  @IsOptional()
  @Matches(ULID_PATTERN, { message: 'resubmitsInvoiceId must be a ULID' })
  resubmitsInvoiceId?: string | null;
}

export class UpdateInvoiceRequestDto
  extends PartialType(
    OmitType(CreateInvoiceRequestDto, ['resubmitsInvoiceId'] as const),
  )
  implements UpdateInvoiceRequest {}

export class CertifyInvoiceRequestDto implements CertifyInvoiceRequest {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 2000)
  note?: string | null;
}

export class RejectInvoiceRequestDto implements RejectInvoiceRequest {
  @Transform(trim)
  @IsString()
  @Length(1, 2000)
  reason!: string;
}

export class ListInvoicesRequestDto
  extends PaginationQueryDto
  implements InvoiceListQuery
{
  @IsOptional()
  @IsEnum(EInvoiceStatus)
  status?: EInvoiceStatus;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 40)
  search?: string;
}
