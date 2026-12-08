import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';
import type { NotificationListQuery } from '@contractflow/contracts-schema';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

/** Query of `GET /notifications`. */
export class ListNotificationsRequestDto
  extends PaginationQueryDto
  implements NotificationListQuery
{
  /** Only unread notifications. Query strings carry it as "true". */
  @IsOptional()
  @Transform(({ value }) =>
    value === undefined || value === ''
      ? undefined
      : value === 'true' || value === true,
  )
  @IsBoolean()
  unread?: boolean;
}
