import { ColumnOptionsResponseDto } from '@/common/dto/column-options-response.dto';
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
import { ProcurementOrderErpListResponseDto } from '../dto/procurement-order-detail-response.dto';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { ReasonDto } from '@/v2/core/engines/approval/reason.dto';
import { SubmitApprovalDto } from '@/v2/core/engines/approval/dto/approval-action.dto';
import {
  CreateAndConfirmProcurementOrderDto,
  CreateProcurementOrderDto,
  ListProcurementOrdersDto,
  ReplaceOrderLinesDto,
  UpdateAndConfirmProcurementOrderDto,
  UpdateProcurementOrderHeaderDto,
} from '../dto/procurement-order.dto';
import { ProcurementOrdersService } from '../procurement-orders-erp.service';

interface RequestWithUser {
  user?: { sub?: string };
}

const can = (action: ErpAction) => ({
  resource: ErpResource.PROCUREMENT_ORDERS,
  action,
});

@ApiTags('procurement_orders')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
// Đã rà lọc chi nhánh: danh sách, chip và gợi ý cột lọc theo chi nhánh; route `:id` kiểm chi nhánh của đơn.
@BranchScoped({ record: { table: 'proc_orders_erp' }, queryParam: 'branchId' })
@Controller('api/v2/procurement-orders-erp')
export class ProcurementOrderController {
  constructor(private readonly service: ProcurementOrdersService) {}

  @RequirePermissions(can(ErpAction.CREATE))
  @Post()
  create(
    @Body() dto: CreateProcurementOrderDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId?: string,
  ) {
    return this.service.create(dto, req.user?.sub ?? '', branchId);
  }

  @RequirePermissions(can(ErpAction.CREATE))
  @ApiOperation({ summary: 'Nhân bản đơn đã từ chối/hủy thành nháp mới' })
  @Post(':id/clone')
  clone(@Param('id', ParseUUIDPipe) id: string, @Req() req: RequestWithUser) {
    return this.service.clone(id, req.user?.sub ?? '');
  }

  @RequirePermissions(can(ErpAction.READ))
  @ApiOkResponse({ type: ProcurementOrderErpListResponseDto })
  @Get()
  list(
    @Query() dto: ListProcurementOrdersDto,
    @CurrentBranchId() branchId?: string,
  ) {
    return this.service.list(dto, branchId);
  }

  @RequirePermissions(can(ErpAction.READ))
  @ApiOperation({ summary: 'Số liệu tổng quan đơn mua (chip tab)' })
  @Get('stats')
  stats(@CurrentBranchId() branchId?: string) {
    return this.service.stats(branchId);
  }

  @RequirePermissions(can(ErpAction.READ))
  @ApiOperation({ summary: 'Số đơn kế tiếp theo ngày (xem trước)' })
  @Get('next-no')
  nextNo(@Query('date') date?: string) {
    return this.service.nextNo(date);
  }

  @RequirePermissions(can(ErpAction.READ))
  @ApiOperation({
    summary: 'Gợi ý giá trị của một cột, áp dụng bộ lọc các cột khác',
  })
  @ApiOkResponse({ type: ColumnOptionsResponseDto })
  @Get('column-options')
  columnOptions(
    @Query('column') column: string,
    @Query('search') search?: string,
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '20',
    @Query('filters') filters?: string,
    @Query('deleted') deleted?: string,
    @CurrentBranchId() branchId?: string,
  ) {
    return this.service.findColumnOptions(
      column,
      search,
      Math.max(1, parseInt(page, 10) || 1),
      Math.max(1, Math.min(200, parseInt(pageSize, 10) || 20)),
      filters,
      deleted === 'only' ? 'only' : undefined,
      branchId,
    );
  }

  @RequirePermissions(can(ErpAction.READ))
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.findOne(id);
  }

  @RequirePermissions(can(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Sửa đầu đơn khi còn nháp' })
  @Patch(':id')
  updateHeader(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProcurementOrderHeaderDto,
  ) {
    return this.service.updateHeader(id, dto);
  }

  @RequirePermissions(can(ErpAction.DELETE))
  @ApiOperation({
    summary: 'Xóa mềm đơn nháp (trả số lượng đã giữ trên PR)',
  })
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: RequestWithUser) {
    return this.service.softDelete(id, req.user?.sub ?? '');
  }

  @RequirePermissions(can(ErpAction.UPDATE))
  @ApiOperation({
    summary: 'Thay dòng khi còn nháp (trả và giữ lại số lượng PR)',
  })
  @Patch(':id/lines')
  replaceLines(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReplaceOrderLinesDto,
  ) {
    return this.service.replaceLines(id, dto);
  }

  @RequirePermissions(can(ErpAction.READ))
  @ApiOperation({ summary: 'Nhật ký các bước duyệt của đơn mua' })
  @Get(':id/approval-events')
  approvalEvents(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.approvalEvents(id);
  }

  @RequirePermissions(can(ErpAction.CREATE), can(ErpAction.UPDATE))
  @ApiOperation({
    summary:
      'Tạo đơn mua và gửi duyệt/ghi nhận trong một bước (một transaction)',
  })
  @Post('save-and-confirm')
  createAndConfirm(
    @Body() dto: CreateAndConfirmProcurementOrderDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId?: string,
  ) {
    return this.service.saveAndConfirm(
      null,
      dto,
      req.user?.sub ?? '',
      branchId,
    );
  }

  @RequirePermissions(can(ErpAction.UPDATE))
  @ApiOperation({
    summary: 'Cập nhật đơn nháp và gửi duyệt/ghi nhận trong một bước',
  })
  @Patch(':id/save-and-confirm')
  updateAndConfirm(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAndConfirmProcurementOrderDto,
    @Req() req: RequestWithUser,
  ) {
    return this.service.saveAndConfirm(id, dto, req.user?.sub ?? '');
  }

  @RequirePermissions(can(ErpAction.UPDATE))
  @Post(':id/submit')
  submit(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SubmitApprovalDto,
    @Req() req: RequestWithUser,
  ) {
    return this.service.transition(
      id,
      'submit',
      req.user?.sub ?? '',
      undefined,
      dto.approverId ?? null,
    );
  }

  @RequirePermissions(can(ErpAction.UPDATE))
  @Post(':id/recall')
  recall(@Param('id', ParseUUIDPipe) id: string, @Req() req: RequestWithUser) {
    return this.service.transition(id, 'recall', req.user?.sub ?? '');
  }

  @RequirePermissions(can(ErpAction.APPROVE))
  @ApiOperation({ summary: 'Duyệt đơn (không được tự duyệt)' })
  @Post(':id/approve')
  approve(@Param('id', ParseUUIDPipe) id: string, @Req() req: RequestWithUser) {
    return this.service.transition(id, 'approve', req.user?.sub ?? '');
  }

  @RequirePermissions(can(ErpAction.REJECT))
  @Post(':id/reject')
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
    @Req() req: RequestWithUser,
  ) {
    return this.service.transition(
      id,
      'reject',
      req.user?.sub ?? '',
      dto.reason,
    );
  }

  @RequirePermissions(can(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Phát hành đơn cho NCC (chỉ từ APPROVED)' })
  @Post(':id/issue')
  issue(@Param('id', ParseUUIDPipe) id: string, @Req() req: RequestWithUser) {
    return this.service.transition(id, 'issue', req.user?.sub ?? '');
  }

  @RequirePermissions(can(ErpAction.UPDATE))
  @Post(':id/cancel')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
    @Req() req: RequestWithUser,
  ) {
    return this.service.transition(
      id,
      'cancel',
      req.user?.sub ?? '',
      dto.reason,
    );
  }

  @RequirePermissions(can(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Đóng thiếu đơn, bắt buộc lý do' })
  @Post(':id/close')
  close(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
    @Req() req: RequestWithUser,
  ) {
    return this.service.transition(
      id,
      'close',
      req.user?.sub ?? '',
      dto.reason,
    );
  }
}
