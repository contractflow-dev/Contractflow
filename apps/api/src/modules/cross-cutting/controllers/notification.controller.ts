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
import { ListNotificationsRequestDto } from '../dto/notification-request.dto';
import { NotificationService } from '../services/notification.service';

/** The signed-in member's own notifications in the header company. */
@Controller('notifications')
@UseGuards(CompanyContextGuard)
export class NotificationController {
  constructor(private readonly notifications: NotificationService) {}

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @Query() query: ListNotificationsRequestDto,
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
  markAllRead(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
  ) {
    return this.notifications.markAllRead({ userId: user.id, companyId });
  }

  @Post(':notificationId/read')
  @HttpCode(HttpStatus.NO_CONTENT)
  markRead(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentCompanyId() companyId: string,
    @Param('notificationId', ParseUlidPipe) notificationId: string,
  ) {
    return this.notifications.markRead(
      { userId: user.id, companyId },
      notificationId,
    );
  }
}
