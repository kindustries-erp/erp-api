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
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import {
  CreateGarageWarehouseDto,
  QueryGarageWarehouseDto,
  UpdateGarageWarehouseDto,
} from '../dto/garage-warehouse.dto';
import { GarageWarehouseService } from '../services/garage-warehouse.service';

const RESOURCE = ErpResource.GARAGE_WAREHOUSES;

/** Danh mục kho theo chi nhánh và mục đích. */
@ApiTags('warehouses-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/warehouses-garage')
export class GarageWarehouseController {
  constructor(private readonly service: GarageWarehouseService) {}

  @RequirePermissions({ resource: RESOURCE, action: ErpAction.READ })
  @ApiOperation({ summary: 'Danh sách kho kèm số mã và số lượng đang có' })
  @Get()
  findAll(@Query() query: QueryGarageWarehouseDto) {
    return this.service.findAll(query);
  }

  @RequirePermissions({ resource: RESOURCE, action: ErpAction.READ })
  @ApiOperation({ summary: 'Chi tiết kho' })
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.findOne(id);
  }

  @RequirePermissions({ resource: RESOURCE, action: ErpAction.CREATE })
  @ApiOperation({ summary: 'Tạo kho trong một chi nhánh' })
  @Post()
  create(
    @Body() dto: CreateGarageWarehouseDto,
    @Req() req: { user?: { sub?: string } },
  ) {
    return this.service.create(dto, req.user?.sub ?? null);
  }

  @RequirePermissions({ resource: RESOURCE, action: ErpAction.UPDATE })
  @ApiOperation({ summary: 'Cập nhật kho; ngừng dùng chỉ khi kho hết hàng' })
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateGarageWarehouseDto,
  ) {
    return this.service.update(id, dto);
  }

  @RequirePermissions({ resource: RESOURCE, action: ErpAction.DELETE })
  @ApiOperation({ summary: 'Xóa mềm kho (chặn khi còn hàng)' })
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(id);
  }
}
