import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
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
import { ColumnOptionsResponseDto } from '@/common/dto/column-options-response.dto';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CreateCaseDto } from '@/v2/modules/cases-garage/dto/case-write.dto';
import { SaveReceptionChecksDto } from '../dto/vehicle-reception-checks.dto';
import { VehicleReceptionListResponseDto } from '../dto/vehicle-reception-response.dto';
import {
  CancelVehicleReceptionDto,
  CreateVehicleReceptionDto,
  QueryVehicleReceptionDto,
  UpdateVehicleReceptionDto,
} from '../dto/vehicle-reception.dto';
import { ReceptionStage } from '../entities/vehicle-reception.enums';
import { VehicleReceptionsGarageService } from '../vehicle-receptions-garage.service';

export interface ReceptionRequest {
  user?: { sub?: string };
  beforeSnapshot?: unknown;
}

const perm = (action: ErpAction) => ({
  resource: ErpResource.GARAGE_VEHICLE_RECEPTIONS,
  action,
});
const audit = (actionType: string) =>
  AuditLog({
    module: 'GARAGE_VEHICLE_RECEPTION',
    actionType,
    entityType: 'VEHICLE_RECEPTION_GARAGE',
  });
const actorOf = (req: ReceptionRequest) => req.user?.sub ?? undefined;

/** Phiếu tiếp nhận và bàn giao xe garage. Route tĩnh khai báo trước `:id`. */
@ApiTags('cases-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cases-garage/receptions')
export class VehicleReceptionController {
  constructor(private readonly service: VehicleReceptionsGarageService) {}

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Danh sách phiếu tiếp nhận (lọc, sắp, phân trang)' })
  @ApiOkResponse({ type: VehicleReceptionListResponseDto })
  @Get()
  findAll(@Query() query: QueryVehicleReceptionDto) {
    return this.service.findAll(query);
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Gợi ý giá trị của một cột' })
  @ApiOkResponse({ type: ColumnOptionsResponseDto })
  @Get('column-options')
  columnOptions(
    @Query('column') column: string,
    @Query('search') search?: string,
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '20',
    @Query('filters') filters?: string,
  ) {
    return this.service.findColumnOptions(
      column,
      search,
      Math.max(1, parseInt(page, 10) || 1),
      Math.max(1, Math.min(200, parseInt(pageSize, 10) || 20)),
      filters,
    );
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Chi tiết phiếu: header, checklist, ảnh' })
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.findOne(id);
  }

  @RequirePermissions(perm(ErpAction.CREATE))
  @audit('CREATE')
  @ApiOperation({ summary: 'Tạo phiếu (DRAFT) và sinh checklist lần nhận' })
  @Post()
  create(@Body() dto: CreateVehicleReceptionDto, @Req() req: ReceptionRequest) {
    return this.service.create(dto, actorOf(req));
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @audit('UPDATE')
  @ApiOperation({ summary: 'Sửa header (DRAFT/RECEIVED)' })
  @Patch(':id')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVehicleReceptionDto,
    @Req() req: ReceptionRequest,
  ) {
    req.beforeSnapshot = await this.service.snapshot(id);
    return this.service.update(id, dto, actorOf(req));
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @audit('UPDATE_CHECKS')
  @ApiOperation({
    summary: 'Lưu kết quả kiểm tra lúc nhận (DRAFT) hoặc lúc giao (RECEIVED)',
  })
  @Put(':id/checks/:stage')
  saveChecks(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('stage', new ParseEnumPipe(ReceptionStage)) stage: ReceptionStage,
    @Body() dto: SaveReceptionChecksDto,
    @Req() req: ReceptionRequest,
  ) {
    return this.service.saveChecks(id, stage, dto, actorOf(req));
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @audit('RECEIVE')
  @ApiOperation({
    summary: 'Nhận xe: DRAFT → RECEIVED (kiểm ảnh bắt buộc theo Setting)',
  })
  @Post(':id/receive')
  receive(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: ReceptionRequest,
  ) {
    return this.service.receive(id, actorOf(req));
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @audit('DELIVER')
  @ApiOperation({ summary: 'Giao xe: RECEIVED → DELIVERED' })
  @Post(':id/deliver')
  deliver(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: ReceptionRequest,
  ) {
    return this.service.deliver(id, actorOf(req));
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @audit('CANCEL')
  @ApiOperation({ summary: 'Hủy phiếu (DRAFT/RECEIVED), bắt buộc lý do' })
  @Post(':id/cancel')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelVehicleReceptionDto,
    @Req() req: ReceptionRequest,
  ) {
    return this.service.cancel(id, dto, actorOf(req));
  }

  @RequirePermissions(perm(ErpAction.READ), {
    resource: ErpResource.GARAGE,
    action: ErpAction.CREATE,
  })
  @ApiOperation({
    summary:
      'Dữ liệu điền sẵn cho form tạo phiếu dịch vụ từ phiếu (409 nếu đã gắn RO hoặc sai trạng thái)',
  })
  @Get(':id/case-draft')
  caseDraft(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.caseDraft(id);
  }

  @RequirePermissions(perm(ErpAction.UPDATE), {
    resource: ErpResource.GARAGE,
    action: ErpAction.CREATE,
  })
  @audit('CREATE_CASE')
  @ApiOperation({
    summary:
      'Tạo phiếu dịch vụ (RO) từ phiếu tiếp nhận (DRAFT/RECEIVED, chưa gắn RO) và gắn vào phiếu. ' +
      'Body là form tạo RO (điền sẵn từ `case-draft`, người dùng đã chỉnh)',
  })
  @Post(':id/create-case')
  createCase(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateCaseDto,
    @CurrentBranchId() branch: string | undefined,
    @Req() req: ReceptionRequest,
  ) {
    return this.service.createCase(id, branch, dto, actorOf(req));
  }

  @RequirePermissions(perm(ErpAction.DELETE))
  @audit('DELETE')
  @ApiOperation({ summary: 'Xóa mềm phiếu nháp' })
  @Delete(':id')
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: ReceptionRequest,
  ) {
    req.beforeSnapshot = await this.service.snapshot(id);
    return this.service.remove(id, actorOf(req));
  }
}
