import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import {
  BranchScoped,
  StrictBranchId,
} from '@/auth/decorators/branch-scoped.decorator';
import { RequireAnyPermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { AuditLog } from '@/v2/core/platform/audit/decorators/audit-log.decorator';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';

import type { CashflowManagementCaller } from '../cashflow-vouchers-management.facade';
import { CashflowVouchersManagementWriteFacade } from '../cashflow-vouchers-management-write.facade';
import {
  CreateManualCashflowDto,
  UpdateCashflowManagementDto,
} from '../dto/cashflow-management-command.dto';
import { PostCashflowManagementDto } from '../dto/cashflow-posting.dto';

interface RequestWithUser {
  user?: { sub?: string };
}

/** Một trong hai quyền theo hành động; facade kiểm tiếp theo nguồn thật của dòng tiền. */
const any = (action: ErpAction) => [
  { resource: ErpResource.BANK_STATEMENTS, action },
  { resource: ErpResource.CASH_STATEMENTS, action },
];

/**
 * Dòng tiền v2, phần ghi: tạo tay, sửa nhãn, hạch toán. Import sao kê ở `CashflowImportController`.
 * Route tĩnh (`manual`) khai báo trước route có `:id`.
 */
@ApiTags('cashflow-vouchers-management')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
// Đã rà lọc chi nhánh: service lọc theo `caller.branchId`, route `:id` kiểm chi nhánh của chứng từ.
@BranchScoped({ record: { table: 'cashflow_vouchers_management' } })
@Controller('api/v2/cashflow-vouchers-management')
export class CashflowManagementCommandController {
  constructor(private readonly facade: CashflowVouchersManagementWriteFacade) {}

  private caller(
    req: RequestWithUser,
    branchId: string | undefined,
    strictBranchId?: string,
  ): CashflowManagementCaller {
    return { userId: req.user?.sub ?? '', branchId, strictBranchId };
  }

  @RequireAnyPermissions(...any(ErpAction.CREATE))
  @ApiOperation({ summary: 'Tạo tay một dòng sao kê NH / sổ quỹ' })
  @AuditLog({ actionType: 'CREATE_MANUAL' })
  @Post('manual')
  createManual(
    @Body() dto: CreateManualCashflowDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
    @StrictBranchId() strict: string | undefined,
  ) {
    return this.facade.createManual(this.caller(req, branchId, strict), dto);
  }

  @RequireAnyPermissions(...any(ErpAction.UPDATE))
  @ApiOperation({
    summary: 'Sửa ghi chú, đối tác, chi nhánh, danh mục, phân loại/mục đích',
  })
  @AuditLog({ actionType: 'UPDATE_LABELS' })
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCashflowManagementDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.update(this.caller(req, branchId), id, dto);
  }

  @RequireAnyPermissions(...any(ErpAction.READ))
  @ApiOperation({ summary: 'Bút toán của dòng tiền' })
  @Get(':id/posting')
  getPosting(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.getPosting(this.caller(req, branchId), id);
  }

  @RequireAnyPermissions(...any(ErpAction.UPDATE))
  @ApiOperation({
    summary: 'Hạch toán tay (chia bút toán theo chi nhánh của dòng)',
  })
  @AuditLog({ actionType: 'POST_JOURNAL' })
  @Post(':id/post')
  post(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PostCashflowManagementDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.post(this.caller(req, branchId), id, dto);
  }

  @RequireAnyPermissions(...any(ErpAction.UPDATE))
  @ApiOperation({ summary: 'Gỡ hạch toán' })
  @AuditLog({ actionType: 'UNPOST_JOURNAL' })
  @Post(':id/unpost')
  unpost(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.unpost(this.caller(req, branchId), id);
  }
}
