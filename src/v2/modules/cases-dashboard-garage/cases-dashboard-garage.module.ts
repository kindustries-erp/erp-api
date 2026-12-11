import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CaseGarage } from '../cases-garage/entities/case-garage.entity';
import { CasesDashboardGarageController } from './controllers/cases-dashboard-garage.controller';
import { CaseDashboardFunnelQueryService } from './services/case-dashboard-funnel-query.service';
import { CaseDashboardKpiQueryService } from './services/case-dashboard-kpi-query.service';
import { CaseDashboardVehiclesQueryService } from './services/case-dashboard-vehicles-query.service';
import { CasesDashboardGarageService } from './services/cases-dashboard-garage.service';
import { PeriodDebtQueryService } from './services/period-debt-query.service';
import { PeriodPnlQueryService } from './services/period-pnl-query.service';
import { PeriodCashflowQueryService } from './services/period-cashflow-query.service';
import { LegacyOpexSummary } from './legacy-source/legacy-opex-summary.port';
import { PeriodReportBuilderService } from './services/period-report-builder.service';
import { PeriodReportJobsService } from './services/period-report-jobs.service';
import { CasesDashboardGarageExportController } from './controllers/cases-dashboard-garage-export.controller';

/**
 * Dashboard garage v2: đọc `cases_garage` (không có bảng mới); báo cáo kỳ đọc thêm sổ nợ `debts_garage`
 * và bảng V1 qua `legacy-source/`. Route `api/v2/cases-dashboard-garage` và job nền
 * `api/v2/cases-dashboard-garage/export/period`,
 * quyền `GARAGE` (READ).
 */
@Module({
  imports: [TypeOrmModule.forFeature([CaseGarage])],
  controllers: [
    CasesDashboardGarageExportController,
    CasesDashboardGarageController,
  ],
  providers: [
    CaseDashboardKpiQueryService,
    CaseDashboardFunnelQueryService,
    CaseDashboardVehiclesQueryService,
    CasesDashboardGarageService,
    PeriodDebtQueryService,
    PeriodPnlQueryService,
    PeriodCashflowQueryService,
    LegacyOpexSummary,
    PeriodReportBuilderService,
    PeriodReportJobsService,
  ],
  exports: [CasesDashboardGarageService],
})
export class CasesDashboardGarageModule {}
