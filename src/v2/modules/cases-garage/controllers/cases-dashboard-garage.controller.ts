import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { toV2OverviewResponse } from '@/v2/core/platform/base';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CoreRbacGuard } from '@/auth/guards/core-rbac.guard';
import { RequirePermissions } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import {
  CaseDashboardListQueryDto,
  CaseDashboardOverviewQueryDto,
} from '../dto/case-dashboard-query.dto';
import { CasesDashboardGarageService } from '../services/cases-dashboard-garage.service';

const DASHBOARD_READ = { resource: ErpResource.GARAGE, action: ErpAction.READ };

/** Tham số HTTP của danh sách xe sang input của facade. */
const toListInput = (q: CaseDashboardListQueryDto) => ({
  dateFrom: q.date_from,
  dateTo: q.date_to,
  stage: q.stage,
  classification: q.classification,
  page: q.page,
  pageSize: q.pageSize,
});

/**
 * Dashboard garage V2 (chỉ đọc `cases_garage`). Mọi số XE là số biển khác nhau;
 * số lệnh và tiền cộng theo lệnh.
 *
 * Ba route: `GET /` (danh sách xe drill-down, phân trang theo xe), `GET /overview`
 * (KPI kỳ và phễu, không đổi khi đổi trang nên tách riêng) và `GET /stats` (chip tab).
 */
@ApiTags('cases-garage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CoreRbacGuard)
@Controller('api/v2/cases-garage')
export class CasesDashboardGarageController {
  constructor(private readonly dashboard: CasesDashboardGarageService) {}

  @RequirePermissions(DASHBOARD_READ)
  @ApiOperation({
    summary: 'KPI tháng/tuần/ngày, dự thu và phễu giai đoạn trong một lần gọi',
  })
  @Get('overview')
  async overview(@Query() q: CaseDashboardOverviewQueryDto) {
    const data = await this.dashboard.getOverview(
      q.date,
      q.date_from,
      q.date_to,
    );
    const m = data.period?.month;
    return toV2OverviewResponse(
      {
        monthVehicles: m?.totalVehicles ?? 0,
        monthCases: m?.totalCases ?? 0,
        monthRevenue: m?.revenue ?? 0,
        monthProfit: m?.profit ?? 0,
        projectedTodayAmount: data.period?.projectedToday?.totalAmount ?? 0,
        projectedMonthAmount: data.period?.projectedMonth?.totalAmount ?? 0,
      },
      {
        period: data.period,
        funnel: data.funnel,
        pnlMonths: data.pnlMonths,
      },
    );
  }

  @RequirePermissions(DASHBOARD_READ)
  @ApiOperation({ summary: 'Số liệu chip tab tháng hiện tại' })
  @Get('stats')
  stats() {
    return this.dashboard.getStats();
  }

  @RequirePermissions(DASHBOARD_READ)
  @ApiOperation({
    summary:
      'Danh sách xe (drill-down) của dashboard, kèm các lệnh của từng xe',
  })
  @Get('overview/vehicles')
  list(@Query() q: CaseDashboardListQueryDto) {
    return this.dashboard.listVehicles(toListInput(q));
  }
}
