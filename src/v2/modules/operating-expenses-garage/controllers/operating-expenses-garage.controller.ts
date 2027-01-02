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
import { ColumnOptionsResponseDto } from '@/common/dto/column-options-response.dto';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import {
  ApplyRecurringOperatingExpenseGarageDto,
  GarageDepreciationQueryDto,
  CreateOperatingExpenseGarageDto,
  OperatingExpenseGarageListResponseDto,
  QueryOperatingExpenseGarageDto,
  UpdateOperatingExpenseGarageDto,
} from '../dto';
import { OperatingExpensesGarageService } from '../operating-expenses-garage.service';

export interface OpexRequest {
  user?: { sub?: string };
  beforeSnapshot?: unknown;
}

const perm = (action: ErpAction) => ({ resource: ErpResource.GARAGE, action });
const audit = (actionType: string) =>
  AuditLog({
    module: 'GARAGE_OPEX',
    actionType,
    entityType: 'OPERATING_EXPENSE_GARAGE',
  });
const actorOf = (req: OpexRequest) => req.user?.sub ?? undefined;

/** Chi phí vận hành garage V2 (`operating_expenses_garage`). Route tĩnh khai báo trước `:id`. */
@ApiTags('operating-expenses-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/operating-expenses-garage')
export class OperatingExpensesGarageController {
  constructor(private readonly service: OperatingExpensesGarageService) {}

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({
    summary: 'Danh sách opex garage (lọc, sắp, phân trang, tổng)',
  })
  @ApiOkResponse({ type: OperatingExpenseGarageListResponseDto })
  @Get()
  findAll(
    @Query() query: QueryOperatingExpenseGarageDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.service.findAll(query, branchId);
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Gợi ý giá trị của một cột' })
  @ApiOkResponse({ type: ColumnOptionsResponseDto })
  @Get('column-options')
  columnOptions(
    @CurrentBranchId() branchId: string | undefined,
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
      branchId,
    );
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Khấu hao theo tháng từ sổ tài sản, chỉ đọc' })
  @Get('depreciation')
  depreciation(@Query() query: GarageDepreciationQueryDto) {
    return this.service.depreciation(query.from, query.to);
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({
    summary: 'Chi phí nhân sự theo tháng từ lương đã chốt, chỉ đọc số tổng',
  })
  @Get('payroll')
  payroll(@Query() query: GarageDepreciationQueryDto) {
    return this.service.payroll(query.from, query.to);
  }

  @RequirePermissions(perm(ErpAction.READ))
  @ApiOperation({ summary: 'Chi tiết một dòng opex' })
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.findOne(id);
  }

  @RequirePermissions(perm(ErpAction.CREATE))
  @audit('CREATE')
  @ApiOperation({ summary: 'Tạo opex (nguồn NATIVE)' })
  @Post()
  create(
    @Body() dto: CreateOperatingExpenseGarageDto,
    @Req() req: OpexRequest,
  ) {
    return this.service.create(dto, actorOf(req));
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @audit('UPDATE')
  @ApiOperation({ summary: 'Áp lặp tháng: this hoặc this_and_future' })
  @Post(':id/apply-recurring')
  async applyRecurring(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApplyRecurringOperatingExpenseGarageDto,
    @Req() req: OpexRequest,
  ) {
    req.beforeSnapshot = await this.service.snapshot(id);
    return this.service.applyRecurring(id, dto, actorOf(req));
  }

  @RequirePermissions(perm(ErpAction.UPDATE))
  @audit('UPDATE')
  @ApiOperation({ summary: 'Sửa opex (dòng từ phiếu chi chỉ đọc)' })
  @Patch(':id')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOperatingExpenseGarageDto,
    @Req() req: OpexRequest,
  ) {
    req.beforeSnapshot = await this.service.snapshot(id);
    return this.service.update(id, dto, actorOf(req));
  }

  @RequirePermissions(perm(ErpAction.DELETE))
  @audit('DELETE')
  @ApiOperation({
    summary: 'Xóa mềm opex (dòng từ phiếu chi chỉ xóa qua phiếu)',
  })
  @Delete(':id')
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: OpexRequest,
  ) {
    req.beforeSnapshot = await this.service.snapshot(id);
    return this.service.remove(id, actorOf(req));
  }
}
