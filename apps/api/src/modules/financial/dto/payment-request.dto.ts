import {
  EPaymentMethod,
  EPaymentStatus,
  ULID_PATTERN,
  type PaymentListQuery,
  type RecordPaymentRequest,
  type RejectPaymentRequest,
} from '@contractflow/contracts-schema';
import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, Length, Matches } from 'class-validator';
import { IsMinorAmount } from '../../../common/dto/minor-amount.validation';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class RecordPaymentRequestDto implements RecordPaymentRequest {
  @Matches(ULID_PATTERN, { message: 'invoiceId must be a ULID' })
  invoiceId!: string;

  @IsMinorAmount('positive')
  amountMinor!: string;

  @IsEnum(EPaymentMethod)
  paymentMethod!: EPaymentMethod;

  @Matches(DAY, { message: 'paymentDate must be YYYY-MM-DD' })
  paymentDate!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 100)
  externalReference?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 2000)
  notes?: string | null;

  /** Letters, digits and dashes, such as a UUID the client generated. */
  @Matches(/^[A-Za-z0-9-]{8,64}$/, {
    message: 'idempotencyKey must be 8 to 64 letters, digits or dashes',
  })
  idempotencyKey!: string;
}

export class RejectPaymentRequestDto implements RejectPaymentRequest {
  @Transform(trim)
  @IsString()
  @Length(1, 2000)
  reason!: string;
}

export class ListPaymentsRequestDto
  extends PaginationQueryDto
  implements PaymentListQuery
{
  @IsOptional()
  @IsEnum(EPaymentStatus)
  status?: EPaymentStatus;

  @IsOptional()
  @Matches(ULID_PATTERN, { message: 'invoiceId must be a ULID' })
  invoiceId?: string;
}
