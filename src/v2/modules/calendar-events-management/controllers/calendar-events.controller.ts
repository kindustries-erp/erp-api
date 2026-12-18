import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CalendarEventsService } from '../calendar-events.service';
import { CreateCalendarEventDto } from '../dto/create-calendar-event.dto';
import { QueryCalendarEventsDto } from '../dto/query-calendar-events.dto';
import { UpdateCalendarEventDto } from '../dto/update-calendar-event.dto';

interface RequestWithUser {
  user?: {
    sub?: string;
    fullName?: string;
    name?: string;
    email?: string;
  };
}

/**
 * Controller sự kiện lịch toàn công ty (V2).
 * Mọi user đã đăng nhập đều xem được lịch; tạo/sửa/xóa kiểm soát qua RBAC `CALENDAR_EVENTS`.
 */
@ApiTags('calendar-events-management')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v2/calendar-events-management')
export class CalendarEventsController {
  constructor(private readonly service: CalendarEventsService) {}

  @Get()
  @ApiOperation({
    summary: 'Danh sách sự kiện lịch toàn công ty theo khoảng ngày',
  })
  async list(@Query() query: QueryCalendarEventsDto) {
    const items = await this.service.list(query);
    return {
      items,
      pagination: {
        total: items.length,
        page: 1,
        pageSize: items.length || 20,
      },
    };
  }

  @Get(':id')
  @ApiOperation({ summary: 'Chi tiết sự kiện lịch theo ID' })
  async detail(@Param('id', ParseUUIDPipe) id: string) {
    return {
      message: 'OK',
      data: await this.service.detail(id),
    };
  }

  @Post()
  @UseGuards(CoreRbacGuard)
  @RequirePermissions({
    resource: ErpResource.CALENDAR_EVENTS,
    action: ErpAction.CREATE,
  })
  @ApiOperation({ summary: 'Tạo sự kiện lịch mới' })
  async create(
    @Req() req: RequestWithUser,
    @Body() dto: CreateCalendarEventDto,
  ) {
    const actor = {
      userId: req.user?.sub ?? '',
      userName: req.user?.fullName ?? req.user?.name ?? req.user?.email ?? null,
    };
    const data = await this.service.create(actor, dto);
    return {
      message: 'Tạo sự kiện lịch thành công',
      data,
    };
  }

  @Patch(':id')
  @UseGuards(CoreRbacGuard)
  @RequirePermissions({
    resource: ErpResource.CALENDAR_EVENTS,
    action: ErpAction.UPDATE,
  })
  @ApiOperation({ summary: 'Cập nhật sự kiện lịch' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCalendarEventDto,
  ) {
    const data = await this.service.update(id, dto);
    return {
      message: 'Cập nhật sự kiện lịch thành công',
      data,
    };
  }

  @Delete(':id')
  @UseGuards(CoreRbacGuard)
  @RequirePermissions({
    resource: ErpResource.CALENDAR_EVENTS,
    action: ErpAction.DELETE,
  })
  @ApiOperation({ summary: 'Xóa mềm sự kiện lịch (kèm xóa mềm tệp đính kèm)' })
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
  ) {
    const data = await this.service.remove(id, req.user?.sub ?? '');
    return {
      message: 'Xóa sự kiện lịch thành công',
      data,
    };
  }
}
