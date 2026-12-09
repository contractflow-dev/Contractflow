import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';
import {
  DEFAULT_PAGE,
  MAX_NOTIFICATION_PAGE_LIMIT,
  type NotificationListQuery,
} from '@contractflow/contracts-schema';

/** `GET /api/company/notifications` query parameters. */
export class NotificationListQueryDto implements NotificationListQuery {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = DEFAULT_PAGE;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_NOTIFICATION_PAGE_LIMIT)
  limit = 20;

  @IsOptional()
  @Transform(({ value }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  unread = false;
}
