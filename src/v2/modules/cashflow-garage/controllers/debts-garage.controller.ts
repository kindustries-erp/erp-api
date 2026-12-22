import {
  BadRequestException,
  Controller,
  Get,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CurrentBranchId } from '@/v2/core/platform/branches';
import { toV2OverviewResponse } from '@/v2/core/platform/base';
import {
  QueryDebtGroupAllocationsDto,
  QueryDebtGroupCasesDto,
  QueryGarageDebtDto,
} from '../dto/query-garage-debt.dto';
import { QueryTimeHorizonCasesDto } from '../dto/query-time-horizon-cases.dto';
import { assertGroupBy } from '../helpers/debt-group.sql';
import { parseOptionsFilters } from '../helpers/column-options-filters.helper';
import { CustomerDebtQueryService } from '../services/customer-debt-query.service';
import { DebtGroupDetailService } from '../services/debt-group-detail.service';
import { DebtsAnalyticsService } from '../services/debts-analytics.service';
import { SupplierDebtQueryService } from '../services/supplier-debt-query.service';
import { TimeHorizonCasesService } from '../services/time-horizon-cases.service';

const DEBTS_READ = {
  resource: ErpResource.GARAGE_DEBTS,
  action: ErpAction.READ,
};

/** Mốc thời gian hợp lệ của drawer analytics. */
export const TIME_HORIZONS = [
  'nextWeekDue',
  'nextMonthDue',
  'overdue31To60',
  'overdue61To90',
  'overdue30To90',
  'criticalOverdue90Plus',
  'forecastNext7Days',
  'forecastNext30Days',
  'expectedCashflow',
  'defaultRiskProvision',
] as const;

/** Phạm vi gợi ý giá trị cột: cùng cách gộp và phạm vi với bảng đang xem (giá trị lạ -> 400). */
function optionsScope(
  branchId: string | undefined,
  groupBy?: string,
  scope?: string,
) {
  return {
    branchId,
    groupBy: groupBy ? assertGroupBy(groupBy) : undefined,
    scope: scope === 'outstanding' ? ('outstanding' as const) : undefined,
  };
}

/**
 * Công nợ garage v2 (chỉ đọc). Route cố định (`column-options`, `customers/cases`, `customers/allocations`, `suppliers/cases`, `suppliers/allocations`, `overview`) đứng trước route có tham số.
 * Response list: `{ items, pagination, summaries }`.
 */
@ApiTags('cashflow-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cashflow-garage/debts')
export class DebtsGarageController {
  constructor(
    private readonly customers: CustomerDebtQueryService,
    private readonly groupDetail: DebtGroupDetailService,
    private readonly suppliers: SupplierDebtQueryService,
    private readonly analytics: DebtsAnalyticsService,
    private readonly horizons: TimeHorizonCasesService,
  ) {}

  @RequirePermissions(DEBTS_READ)
  @ApiOperation({
    summary: 'Công nợ phải thu, gộp theo groupBy (mặc định theo xe)',
  })
  @Get('customers')
  customersList(
    @Query() query: QueryGarageDebtDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.customers.findPage({
      ...query,
      branchId,
      from: query.date_from,
      to: query.date_to,
    });
  }

  @RequirePermissions(DEBTS_READ)
  @ApiOperation({
    summary:
      'Chi tiết phải thu của một nhóm (xe, khách, đối tượng): phiếu, dòng tổng, bảng phụ',
  })
  @Get('customers/cases')
  customerCases(
    @Query() query: QueryDebtGroupCasesDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.groupCases('RECEIVABLE', query, branchId);
  }

  @RequirePermissions(DEBTS_READ)
  @ApiOperation({
    summary: 'Phiếu thu đã phân bổ vào phải thu của một nhóm và một bên',
  })
  @Get('customers/allocations')
  customerAllocations(
    @Query() query: QueryDebtGroupAllocationsDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.groupAllocations('RECEIVABLE', query, branchId);
  }

  @RequirePermissions(DEBTS_READ)
  @ApiOperation({ summary: 'Gợi ý giá trị cột công nợ khách hàng' })
  @Get('customers/column-options')
  customersColumnOptions(
    @Query('column') column: string,
    @CurrentBranchId() branchId: string | undefined,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('filters') filters?: string,
    @Query('groupBy') groupBy?: string,
    @Query('scope') scope?: string,
  ) {
    return this.customers.findColumnOptions(
      column,
      { search, page, pageSize, filters: parseOptionsFilters(filters) },
      optionsScope(branchId, groupBy, scope),
    );
  }

  @RequirePermissions(DEBTS_READ)
  @ApiOperation({
    summary: 'Công nợ phải trả, gộp theo groupBy (mặc định theo xe)',
  })
  @Get('suppliers')
  suppliersList(
    @Query() query: QueryGarageDebtDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.suppliers.findPage({
      ...query,
      branchId,
      from: query.date_from,
      to: query.date_to,
    });
  }

  @RequirePermissions(DEBTS_READ)
  @ApiOperation({
    summary:
      'Chi tiết phải trả của một nhóm (xe, khách, đối tượng): phiếu, dòng tổng, bảng phụ',
  })
  @Get('suppliers/cases')
  supplierCases(
    @Query() query: QueryDebtGroupCasesDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.groupCases('PAYABLE', query, branchId);
  }

  @RequirePermissions(DEBTS_READ)
  @ApiOperation({
    summary: 'Phiếu chi đã phân bổ vào phải trả của một nhóm và một bên',
  })
  @Get('suppliers/allocations')
  supplierAllocations(
    @Query() query: QueryDebtGroupAllocationsDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    return this.groupAllocations('PAYABLE', query, branchId);
  }

  @RequirePermissions(DEBTS_READ)
  @ApiOperation({ summary: 'Gợi ý giá trị cột công nợ nhà cung cấp' })
  @Get('suppliers/column-options')
  suppliersColumnOptions(
    @Query('column') column: string,
    @CurrentBranchId() branchId: string | undefined,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('filters') filters?: string,
    @Query('groupBy') groupBy?: string,
    @Query('scope') scope?: string,
  ) {
    return this.suppliers.findColumnOptions(
      column,
      { search, page, pageSize, filters: parseOptionsFilters(filters) },
      optionsScope(branchId, groupBy, scope),
    );
  }

  @RequirePermissions(DEBTS_READ)
  @ApiOperation({
    summary: 'Số liệu tổng quan công nợ phải thu/phải trả (chip tab)',
  })
  @Get('stats')
  stats(@CurrentBranchId() branchId: string | undefined) {
    return this.analytics.getStats(branchId);
  }

  @RequirePermissions(DEBTS_READ)
  @ApiOperation({ summary: 'Tổng quan phân tích công nợ phải thu và phải trả' })
  @Get('overview')
  async analyticsOverview(
    @CurrentBranchId() branchId: string | undefined,
    @Query('date_from') dateFrom?: string,
    @Query('date_to') dateTo?: string,
    @Query('groupBy') groupBy?: string,
  ) {
    const data = await this.analytics.getAnalytics({
      branchId,
      dateFrom,
      dateTo,
      groupBy: groupBy ? assertGroupBy(groupBy) : undefined,
    });
    const s = data.summary;
    return toV2OverviewResponse(
      {
        totalReceivable: s?.totalReceivable ?? 0,
        paidReceivable: s?.paidReceivable ?? 0,
        remainingReceivable: s?.remainingReceivable ?? 0,
        totalPayable: s?.totalPayable ?? 0,
        paidPayable: s?.paidPayable ?? 0,
        remainingPayable: s?.remainingPayable ?? 0,
        netBalance: s?.netBalance ?? 0,
        collectionRate: s?.collectionRate ?? 0,
        paymentRate: s?.paymentRate ?? 0,
      },
      data as unknown as Record<string, unknown>,
    );
  }

  @RequirePermissions(DEBTS_READ)
  @ApiOperation({ summary: 'Vụ việc còn nợ theo mốc thời gian' })
  @Get('overview/time-horizons/:horizon/cases')
  horizonCases(
    @Param('horizon') horizon: string,
    @Query() query: QueryTimeHorizonCasesDto,
    @CurrentBranchId() branchId: string | undefined,
  ) {
    if (!(TIME_HORIZONS as readonly string[]).includes(horizon)) {
      throw new BadRequestException('Mốc thời gian không hợp lệ.');
    }
    return this.horizons.findCases({
      horizon,
      branchId,
      dateFrom: query.date_from,
      dateTo: query.date_to,
      search: query.search,
      page: query.page,
      pageSize: query.pageSize,
      sortBy: query.sortBy,
      sortOrder: query.sortOrder,
      groupBy: query.groupBy,
    });
  }

  private groupAllocations(
    direction: 'RECEIVABLE' | 'PAYABLE',
    query: QueryDebtGroupAllocationsDto,
    branchId: string | undefined,
  ) {
    return this.groupDetail.findGroupAllocations({
      ...query,
      direction,
      groupBy: query.groupBy ?? 'vehicle',
      branchId,
      from: query.date_from,
      to: query.date_to,
    });
  }

  private groupCases(
    direction: 'RECEIVABLE' | 'PAYABLE',
    query: QueryDebtGroupCasesDto,
    branchId: string | undefined,
  ) {
    return this.groupDetail.findGroupCases({
      ...query,
      direction,
      groupBy: query.groupBy ?? 'vehicle',
      branchId,
      from: query.date_from,
      to: query.date_to,
    });
  }
}
