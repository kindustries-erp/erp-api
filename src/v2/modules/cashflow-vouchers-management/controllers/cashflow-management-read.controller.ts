import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { BranchScoped } from '@/auth/decorators/branch-scoped.decorator';
import { RequireAnyPermissions } from '@/auth/decorators/require-permissions.decorator';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import {
  CashflowVouchersManagementFacade,
  type CashflowManagementCaller,
} from '../cashflow-vouchers-management.facade';
import { QueryCashflowB03Dto } from '../dto/cashflow-b03-report.dto';
import {
  QueryCashflowManagementColumnOptionsDto,
  QueryCashflowManagementDto,
} from '../dto/query-cashflow-management.dto';

interface RequestWithUser {
  user?: { sub?: string };
}

/** Quyền đọc sao kê NH hoặc sổ quỹ; facade thu hẹp nguồn theo quyền thật của user. */
const READ_ANY = [
  { resource: ErpResource.BANK_STATEMENTS, action: ErpAction.READ },
  { resource: ErpResource.CASH_STATEMENTS, action: ErpAction.READ },
];

/**
 * Dòng tiền v2 (sao kê NH + sổ quỹ), phần đọc. Route tĩnh (`column-options`, `purpose-accounts`,
 * `dashboard-stats`, `partner-stats`, `reports/b03`) đứng trước `:id`.
 */
@ApiTags('cashflow-vouchers-management')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
// Đã rà lọc chi nhánh: service lọc theo `caller.branchId`, route `:id` kiểm chi nhánh của chứng từ.
@BranchScoped({ record: { table: 'cashflow_vouchers_management' } })
@Controller('api/v2/cashflow-vouchers-management')
export class CashflowManagementReadController {
  constructor(private readonly facade: CashflowVouchersManagementFacade) {}

  private caller(
    req: RequestWithUser,
    branchId: string | undefined,
  ): CashflowManagementCaller {
    return { userId: req.user?.sub ?? '', branchId };
  }

  @RequireAnyPermissions(...READ_ANY)
  @ApiOperation({ summary: 'Danh sách dòng tiền (sao kê NH + sổ quỹ)' })
  @Get()
  list(
    @Query() q: QueryCashflowManagementDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.list(this.caller(req, branchId), q);
  }

  @RequireAnyPermissions(...READ_ANY)
  @ApiOperation({ summary: 'Gợi ý giá trị cột dòng tiền' })
  @Get('column-options')
  columnOptions(
    @Query() q: QueryCashflowManagementColumnOptionsDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    const { column, search, page, pageSize, ...filters } = q;
    return this.facade.columnOptions(
      this.caller(req, branchId),
      column,
      { search, page: String(page ?? ''), pageSize: String(pageSize ?? '') },
      filters,
    );
  }

  @RequireAnyPermissions(...READ_ANY)
  @ApiOperation({
    summary: 'Tài khoản đối ứng của từng mục đích theo quy tắc hạch toán',
  })
  @Get('purpose-accounts')
  purposeAccounts() {
    return this.facade.purposeAccounts();
  }

  @RequireAnyPermissions(...READ_ANY)
  @ApiOperation({
    summary: 'Số liệu chip tab dòng tiền theo khung V2StatsResponse',
  })
  @Get('stats')
  stats(
    @Query() q: QueryCashflowManagementDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.tabStats(this.caller(req, branchId), q);
  }

  @RequireAnyPermissions(...READ_ANY)
  @ApiOperation({
    summary: 'Tổng quan dòng tiền: tổng thu chi, xu hướng 6 tháng, top',
  })
  @Get('dashboard-stats')
  dashboardStats(
    @Query() q: QueryCashflowManagementDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.dashboardStats(this.caller(req, branchId), q);
  }

  @RequireAnyPermissions(...READ_ANY)
  @ApiOperation({ summary: 'Thu chi gom theo đối tác' })
  @Get('partner-stats')
  partnerStats(
    @Query() q: QueryCashflowManagementDto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.partnerStats(this.caller(req, branchId), q);
  }

  @RequireAnyPermissions(...READ_ANY)
  @ApiOperation({
    summary: 'Báo cáo lưu chuyển tiền tệ B03-DN theo tháng (chỉ tiêu × tháng)',
  })
  // Báo cáo nhận `?branchId`: guard phải kiểm và ép tham số này, không chỉ header.
  @BranchScoped({ queryParam: 'branchId' })
  @Get('reports/b03')
  b03Report(
    @Query() q: QueryCashflowB03Dto,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.b03Report(this.caller(req, branchId), q);
  }

  @RequireAnyPermissions(...READ_ANY)
  @ApiOperation({ summary: 'Sơ đồ chứng từ liên kết của dòng tiền' })
  @Get(':id/traceability-graph')
  traceabilityGraph(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.traceabilityGraph(this.caller(req, branchId), id);
  }

  @RequireAnyPermissions(...READ_ANY)
  @ApiOperation({
    summary: 'Chi tiết dòng tiền kèm hóa đơn và phiếu garage liên kết',
  })
  @Get(':id')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.facade.findOne(this.caller(req, branchId), id);
  }
}
