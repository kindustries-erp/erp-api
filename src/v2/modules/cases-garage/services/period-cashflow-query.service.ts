import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { GARAGE_DEBT_BASELINE_DATE } from '../../cashflow-garage/helpers/garage-debt-sql.helper';
import type {
  PeriodCashflow,
  PeriodPrevious,
  PeriodVoucherRow,
} from '../dto/period-report.types';
import {
  classifyVoucher,
  previousPeriodRange,
  summarizeCashflow,
} from '../helpers/period-cashflow.helper';
import {
  loadLegacyPeriodVouchers,
  type LegacyVoucherScope,
} from '../legacy-source/legacy-period-vouchers.reader';
import { PeriodDebtQueryService } from './period-debt-query.service';

/**
 * Thu chi trong kỳ cho báo cáo kỳ V2: phiếu thu chi xưởng (đọc bảng V1 qua `legacy-source/`) đã phân
 * nhóm Thu, Dự thu, Chi, Dự chi; kèm số liệu kỳ liền trước cho dòng so sánh trên Tổng quan.
 */
@Injectable()
export class PeriodCashflowQueryService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly debts: PeriodDebtQueryService,
  ) {}

  async load(scope: LegacyVoucherScope): Promise<PeriodCashflow> {
    const vouchers = await this.vouchers(scope);
    return { vouchers, totals: summarizeCashflow(vouchers) };
  }

  /** Kỳ liền trước cùng độ dài; `undefined` khi kỳ trước bắt đầu trước mốc theo dõi công nợ. */
  async loadPrevious(
    scope: LegacyVoucherScope,
  ): Promise<PeriodPrevious | undefined> {
    const range = previousPeriodRange(
      scope.from,
      scope.to,
      GARAGE_DEBT_BASELINE_DATE,
    );
    if (!range) return undefined;
    const prev = { ...range, branchId: scope.branchId };
    const [vouchers, customerRows, supplierRows] = await Promise.all([
      this.vouchers(prev),
      this.debts.customerRows(prev),
      this.debts.supplierRows(prev),
    ]);
    return { range, vouchers, customerRows, supplierRows };
  }

  /** Phiếu trong kỳ đã phân nhóm; phiếu hủy hoặc trạng thái lạ bị bỏ. */
  private async vouchers(
    scope: LegacyVoucherScope,
  ): Promise<PeriodVoucherRow[]> {
    const rows = await loadLegacyPeriodVouchers(this.dataSource.manager, scope);
    const out: PeriodVoucherRow[] = [];
    for (const row of rows) {
      const category = classifyVoucher(row.type, row.paymentStatus);
      if (!category) continue;
      out.push({
        ...row,
        type: row.type === 'PAYMENT' ? 'PAYMENT' : 'RECEIPT',
        category,
      });
    }
    return out;
  }
}
