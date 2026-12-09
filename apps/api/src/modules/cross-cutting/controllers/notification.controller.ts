import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentCompanyId } from '../../../common/decorators/current-company-id.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { CompanyContextGuard } from '../../../common/guards/company-context.guard';
import { ParseUlidPipe } from '../../../common/pipes/parse-ulid.pipe';
import type { AuthenticatedUser } from '../../identity/interface/auth-context.interface';
import { NotificationListQueryDto } from '../dto/notification-request.dto';
import { NotificationService } from '../services/notification.service';

/**
 * The signed-in person's own notifications in the company named by
 * X-Company-Id. The person comes from the session, never from the request.
 */
@Controller('company/notifications')
@UseGuards(CompanyContextGuard)
export class NotificationController {
  constructor(private readonly notifications: NotificationService) {}

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @Query() query: NotificationListQueryDto,
  ) {
    return this.notifications.list({ userId: user.id, companyId }, query);
  }

  @Get('unread-count')
  unreadCount(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
  ) {
    return this.notifications.unreadCount({ userId: user.id, companyId });
  }

  @Post('read-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  async markAllRead(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
  ): Promise<void> {
    await this.notifications.markAllRead({ userId: user.id, companyId });
  }

  @Post(':notificationId/read')
  @HttpCode(HttpStatus.NO_CONTENT)
  async markRead(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @Param('notificationId', ParseUlidPipe) notificationId: string,
  ): Promise<void> {
    await this.notifications.markRead(
      { userId: user.id, companyId },
      notificationId,
    );
  }
}
