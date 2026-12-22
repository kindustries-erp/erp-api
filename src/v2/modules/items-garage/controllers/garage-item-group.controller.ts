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
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import {
  CreateGarageItemGroupDto,
  QueryGarageItemGroupDto,
  UpdateGarageItemGroupDto,
} from '../dto/garage-item-group.dto';
import { GarageItemGroupService } from '../services/garage-item-group.service';

/**
 * Nhóm hàng garage và tài khoản kế toán của nhóm. Đăng ký trước
 * `GarageItemController` để `groups` không bị hiểu thành `:id` của mã hàng.
 */
@ApiTags('items-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/items-garage/groups')
export class GarageItemGroupController {
  constructor(private readonly service: GarageItemGroupService) {}

  @RequirePermissions({
    resource: ErpResource.GARAGE_ITEMS,
    action: ErpAction.READ,
  })
  @ApiOperation({ summary: 'Danh sách nhóm hàng (phân trang, tìm kiếm)' })
  @Get()
  findAll(@Query() query: QueryGarageItemGroupDto) {
    return this.service.findAll(query);
  }

  @RequirePermissions({
    resource: ErpResource.GARAGE_ITEMS,
    action: ErpAction.READ,
  })
  @ApiOperation({ summary: 'Chi tiết nhóm hàng' })
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.findOne(id);
  }

  @RequirePermissions({
    resource: ErpResource.GARAGE_ITEMS,
    action: ErpAction.CREATE,
  })
  @ApiOperation({ summary: 'Tạo nhóm hàng' })
  @Post()
  create(@Body() dto: CreateGarageItemGroupDto) {
    return this.service.create(dto);
  }

  @RequirePermissions({
    resource: ErpResource.GARAGE_ITEMS,
    action: ErpAction.UPDATE,
  })
  @ApiOperation({ summary: 'Cập nhật nhóm hàng' })
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateGarageItemGroupDto,
  ) {
    return this.service.update(id, dto);
  }

  @RequirePermissions({
    resource: ErpResource.GARAGE_ITEMS,
    action: ErpAction.DELETE,
  })
  @ApiOperation({ summary: 'Xóa mềm nhóm hàng (chặn khi còn mã hàng)' })
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(id);
  }
}
