import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import type { ExportProgressReporter } from '@/v2/core/export-jobs-core';
import { BranchManagement } from '@/v2/modules/branches-management/entities/branch-management.entity';
import { GARAGE_DEBT_BASELINE_DATE } from '../../cashflow-garage/helpers/garage-debt-sql.helper';
import {
  PERIOD_REPORT_SECTION_KEYS,
  type PeriodReportSectionKey,
} from '../dto/period-report.types';
import {
  buildLegacyPeriodWorkbook,
  resolveLegacyPnlWindow,
} from '../legacy-source/legacy-period-workbook.port';
import { PeriodCashflowQueryService } from './period-cashflow-query.service';
import { PeriodDebtQueryService, vnToday } from './period-debt-query.service';
import { PeriodPnlQueryService } from './period-pnl-query.service';

export const PERIOD_REPORT_TOTAL_UNITS = 100;

export interface PeriodReportRequest {
  /** `YYYY-MM-DD`; thiếu thì từ mốc theo dõi công nợ đến nay. */
  from?: string;
  to?: string;
  /** Mục cần xuất; thiếu hoặc rỗng thì đủ 6 mục. */
  sections?: readonly PeriodReportSectionKey[];
}

/** Mục cần xuất theo thứ tự chuẩn; thiếu thì đủ 6 mục. */
export function resolveSections(
  sections?: readonly PeriodReportSectionKey[],
): PeriodReportSectionKey[] {
  if (!sections?.length) return [...PERIOD_REPORT_SECTION_KEYS];
  return PERIOD_REPORT_SECTION_KEYS.filter((k) => sections.includes(k));
}

/**
 * File Excel báo cáo kỳ Garage V2 (tab Tổng quan): công nợ từ sổ nợ V2, lãi lỗ theo quy tắc V2,
 * thu chi từ phiếu V1. Chỉ tải nguồn mà mục được chọn cần; Tổng quan cần công nợ, nợ quá hạn,
 * thu chi và kỳ trước. File dựng bằng bộ dựng của V1 để sheet, cột và biểu đồ giữ nguyên.
 */
@Injectable()
export class PeriodReportBuilderService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly debts: PeriodDebtQueryService,
    private readonly pnl: PeriodPnlQueryService,
    private readonly cashflow: PeriodCashflowQueryService,
  ) {}

  async build(
    branchId: string | undefined,
    request: PeriodReportRequest,
    onProgress: ExportProgressReporter = () => undefined,
    now: Date = new Date(),
  ): Promise<Buffer> {
    const total = PERIOD_REPORT_TOTAL_UNITS;
    const sections = resolveSections(request.sections);
    const has = (k: PeriodReportSectionKey) => sections.includes(k);
    const overview = has('overview');
    const { from, to } = request;
    const scope = { branchId, from: from ?? GARAGE_DEBT_BASELINE_DATE, to };

    onProgress(5, total, 'Đang truy vấn công nợ trong kỳ...');
    const period =
      overview || has('receivables') || has('payables')
        ? await this.debts.loadPeriod(scope, vnToday(now))
        : { customerRows: [], supplierRows: [], customerSections: [] };

    onProgress(40, total, 'Đang tổng hợp nợ quá hạn...');
    const open =
      overview || has('overdue')
        ? await this.debts.loadOpen(branchId)
        : { customerRows: [], supplierRows: [] };

    onProgress(60, total, 'Đang tổng hợp thu chi và báo cáo lợi nhuận...');
    const window = resolveLegacyPnlWindow(from, to, now);
    const [cash, pnlMonths, previous, branchLabel] = await Promise.all([
      overview || has('cashflow')
        ? this.cashflow.load({ from, to, branchId })
        : undefined,
      has('pnl') ? this.pnl.loadMonthly(window.end, window.months) : [],
      overview ? this.cashflow.loadPrevious({ from, to, branchId }) : undefined,
      this.branchLabel(branchId),
    ]);

    onProgress(85, total, 'Đang tạo file Excel...');
    const buffer = await buildLegacyPeriodWorkbook({
      sections,
      from,
      to,
      asOfDate: now,
      branchLabel,
      pnlMonths,
      pnlPeriodSize: window.size,
      vouchers: cash?.vouchers ?? [],
      customerRows: period.customerRows,
      supplierRows: period.supplierRows,
      customerSections: period.customerSections,
      openCustomerRows: open.customerRows,
      openSupplierRows: open.supplierRows,
      previous,
    });
    onProgress(100, total, 'Hoàn tất.');
    return buffer;
  }

  /** Tên chi nhánh ERP (quyết định Q3 đợt 2). */
  private async branchLabel(branchId?: string): Promise<string | undefined> {
    if (!branchId) return undefined;
    const row = await this.dataSource.manager.findOne(BranchManagement, {
      select: { id: true, name: true },
      where: { id: branchId },
    });
    return row?.name ?? undefined;
  }
}
