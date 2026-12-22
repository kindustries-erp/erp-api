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
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import {
  CreateVehicleCheckTemplateDto,
  QueryVehicleCheckTemplatesDto,
  ReorderVehicleCheckTemplatesDto,
  UpdateVehicleCheckTemplateDto,
  VehicleCheckTemplateTreeDto,
} from '../dto/vehicle-check-template.dto';
import { VehicleCheckTemplatesGarageService } from '../vehicle-check-templates-garage.service';

interface ActorRequest {
  user?: { sub?: string };
}

const perm = (action: ErpAction) => ({
  resource: ErpResource.GARAGE_VEHICLE_CHECK_TEMPLATES,
  action,
});
const audit = (actionType: string) =>
  AuditLog({
    module: 'GARAGE_VEHICLE_RECEPTION',
    actionType,
    entityType: 'VEHICLE_CHECK_TEMPLATE_GARAGE',
  });
const actorOf = (req: ActorRequest) => req.user?.sub ?? undefined;

/** Setting phiếu tiếp nhận xe garage. Đọc: lập phiếu; ghi: quyền `update` của resource Setting. */
@ApiTags('vehicle-check-templates-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/vehicle-check-templates-garage')
export class VehicleCheckTemplateController {
  constructor(private readonly service: VehicleCheckTemplatesGarageService) {}

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Cây khối → hạng mục và các góc chụp ảnh' })
  @ApiOkResponse({ type: VehicleCheckTemplateTreeDto })
  @Get()
  findTree(@Query() query: QueryVehicleCheckTemplatesDto) {
    return this.service.findTree(query);
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @audit('REORDER')
  @ApiOperation({ summary: 'Sắp xếp lại các dòng cùng cấp' })
  @Patch('reorder')
  reorder(
    @Body() dto: ReorderVehicleCheckTemplatesDto,
    @Req() req: ActorRequest,
  ) {
    return this.service.reorder(dto, actorOf(req));
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @audit('CREATE')
  @ApiOperation({ summary: 'Thêm khối, hạng mục hoặc góc chụp' })
  @Post()
  create(@Body() dto: CreateVehicleCheckTemplateDto, @Req() req: ActorRequest) {
    return this.service.create(dto, actorOf(req));
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @audit('UPDATE')
  @ApiOperation({ summary: 'Sửa tên, bật/tắt, cờ bắt buộc…' })
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVehicleCheckTemplateDto,
    @Req() req: ActorRequest,
  ) {
    return this.service.update(id, dto, actorOf(req));
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @audit('DELETE')
  @ApiOperation({ summary: 'Xóa mềm (dòng hệ thống chỉ cho tắt)' })
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: ActorRequest) {
    return this.service.remove(id, actorOf(req));
  }
}
