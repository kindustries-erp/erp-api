import {
  BadRequestException,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import {
  RequireAnyPermissions,
  RequirePermissions,
} from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { toV2OverviewResponse } from '@/v2/core/platform/base';
import {
  CheckCashflowDuplicateGarageDto,
  QueryCashflowVoucherGarageDto,
} from '../dto/query-cashflow-voucher-garage.dto';
import { QueryCashflowPartnerGarageDto } from '../dto/query-cashflow-partner-garage.dto';
import { CashflowPartnerGarageService } from '../services/cashflow-partner-garage.service';
import { CashflowVoucherGarageAllocationService } from '../services/cashflow-voucher-garage-allocation.service';
import { CashflowVoucherGarageInsightService } from '../services/cashflow-voucher-garage-insight.service';
import { CashflowVoucherGarageQueryService } from '../services/cashflow-voucher-garage-query.service';
import { VoucherCaseDebtLinesService } from '../services/voucher-case-debt-lines.service';

const CASHFLOW = ErpResource.GARAGE_CASHFLOW;
const READ = { resource: CASHFLOW, action: ErpAction.READ };

/**
 * Phiếu thu chi garage v2 (chỉ đọc). Lệnh ghi đi qua orchestrator `debts-flow-garage`.
 * Route cố định (`column-options`, `dashboard`, `stats`, `duplicate-check`, `partners`,
 * `case-debt-lines`) đứng trước `:id`.
 */
@ApiTags('cashflow-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cashflow-garage')
export class CashflowVouchersGarageController {
  constructor(
    private readonly query: CashflowVoucherGarageQueryService,
    private readonly insight: CashflowVoucherGarageInsightService,
    private readonly allocations: CashflowVoucherGarageAllocationService,
    private readonly partners: CashflowPartnerGarageService,
    private readonly debtLines: VoucherCaseDebtLinesService,
  ) {}

  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Danh sách phiếu thu chi garage' })
  @Get('vouchers')
  list(
    @Query() q: QueryCashflowVoucherGarageDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.query.findPage({ ...q, branchId });
  }

  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Gợi ý giá trị cột phiếu thu chi' })
  @Get('vouchers/column-options')
  columnOptions(
    @Query('column') column: string,
    @CurrentBranchId() branchId: string | undefined,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.query.findColumnOptions(
      column,
      { search, page, pageSize },
      { branchId },
    );
  }

  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Số tổng thu chi của kỳ và tiền vào, ra 12 tháng' })
  @Get('overview')
  async dashboard(
    @CurrentBranchId() branchId: string | undefined,
    @Query('date_from') dateFrom?: string,
    @Query('date_to') dateTo?: string,
  ) {
    const [data, months] = await Promise.all([
      this.insight.getDashboard(branchId, { from: dateFrom, to: dateTo }),
      this.insight.getMonthlyFlow(branchId, dateTo),
    ]);
    return toV2OverviewResponse(
      {
        receiptPaid: data.receiptPaid ?? 0,
        paymentPaid: data.paymentPaid ?? 0,
        receiptExpected: data.receiptExpected ?? 0,
        paymentExpected: data.paymentExpected ?? 0,
        netPaid: (data.receiptPaid ?? 0) - (data.paymentPaid ?? 0),
        netExpected: (data.receiptExpected ?? 0) - (data.paymentExpected ?? 0),
        voucherCount: data.voucherCount ?? 0,
      },
      { months },
    );
  }

  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Số liệu tổng quan thu chi theo kỳ (chip tab)' })
  @Get('stats')
  stats(
    @CurrentBranchId() branchId: string | undefined,
    @Query('date_from') dateFrom?: string,
    @Query('date_to') dateTo?: string,
  ) {
    return this.insight.getStats(branchId, {
      from: dateFrom,
      to: dateTo,
    });
  }

  @RequireAnyPermissions(
    { resource: CASHFLOW, action: ErpAction.CREATE },
    { resource: CASHFLOW, action: ErpAction.UPDATE },
  )
  @ApiOperation({ summary: 'Cảnh báo phiếu có thể trùng' })
  @Get('vouchers/duplicate-check')
  duplicateCheck(
    @Query() q: CheckCashflowDuplicateGarageDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.insight.findPotentialDuplicates(branchId, q);
  }

  @RequirePermissions(READ)
  @ApiOperation({
    summary: 'Gợi ý đối tượng thu chi (tên không dấu hoặc số tài khoản)',
  })
  @Get('vouchers/partners')
  partnerSuggestions(@Query() q: QueryCashflowPartnerGarageDto) {
    return this.partners.search(q.search, q.limit ?? 10);
  }

  @RequirePermissions(READ)
  @ApiOperation({
    summary: 'Các khoản nợ của phiếu dịch vụ để chọn khi lập phiếu',
  })
  @Get('vouchers/case-debt-lines')
  caseDebtLines(
    @Query('caseId', ParseUUIDPipe) caseId: string,
    @CurrentBranchId() branchId: string | undefined,
    @Query('voucherId', new ParseUUIDPipe({ optional: true }))
    voucherId?: string,
  ) {
    return this.debtLines.find(branchId, caseId, voucherId);
  }

  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Chi tiết một phiếu theo số phiếu' })
  @Get('vouchers/by-code/:code')
  byCode(
    @Param('code') code: string,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.query.findByCode(branchId, code);
  }

  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Phiếu đã trừ vào khoản nợ nào' })
  @Get('vouchers/:id/allocations')
  allocationsOf(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.allocations.findByVoucher(branchId, id);
  }

  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Chi tiết một phiếu' })
  @Get('vouchers/:id')
  detail(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.query.findOne(branchId, id);
  }
}
