import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';

import {
  type AccountingRegime,
  DEFAULT_ACCOUNTING_REGIME,
} from '@/v2/modules/company-profile-management';
import type { CashflowManagementSourceType } from '../entities/cashflow-voucher-management.entity';
import { B03_FLOWS_SQL } from '../helpers/cashflow-b03.sql';
import {
  type B03FlowRow,
  type B03ReportRow,
  buildB03Rows,
} from '../helpers/cashflow-b03-report.helper';
import { masterBalancesSql } from '../helpers/cashflow-master.sql';

export interface B03ReportQuery {
  year: number;
  /** Chi nhánh của TK ngân hàng / sổ quỹ; trống là toàn công ty. */
  branchId?: string | null;
  /** Nguồn user được xem; trống là cả ngân hàng và sổ quỹ. */
  sourceType?: CashflowManagementSourceType | null;
  /** Chế độ kế toán: chỉ đổi tên mẫu (B03-DN / B03-DNN), cùng mã chỉ tiêu. */
  regime?: AccountingRegime;
}

export interface B03Report {
  form: 'B03-DN' | 'B03-DNN';
  regime: AccountingRegime;
  year: number;
  branchId: string | null;
  rows: B03ReportRow[];
}

/**
 * Báo cáo lưu chuyển tiền tệ B03-DN theo tháng (phương pháp trực tiếp), tính từ dòng tiền V2 theo
 * Mục đích. Số dư đầu kỳ (60) lấy như danh mục TK ngân hàng / sổ quỹ.
 */
@Injectable()
export class CashflowB03ReportService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async report(q: B03ReportQuery): Promise<B03Report> {
    const start = `${q.year}-01-01`;
    const branchId = q.branchId ?? null;
    const [flows, opening] = await Promise.all([
      this.dataSource.query(B03_FLOWS_SQL, [
        start,
        branchId,
        q.sourceType ?? null,
      ]) as Promise<B03FlowRow[]>,
      this.opening(start, branchId, q.sourceType ?? null),
    ]);
    const regime = q.regime ?? DEFAULT_ACCOUNTING_REGIME;
    return {
      form: regime === 'TT133' ? 'B03-DNN' : 'B03-DN',
      regime,
      year: q.year,
      branchId,
      rows: buildB03Rows(flows, opening),
    };
  }

  /** Tổng số dư đầu năm của các danh mục trong phạm vi. */
  private async opening(
    start: string,
    branchId: string | null,
    sourceType: CashflowManagementSourceType | null,
  ): Promise<number> {
    const kinds: CashflowManagementSourceType[] = sourceType
      ? [sourceType]
      : ['BANK', 'CASH'];
    const lists = await Promise.all(
      kinds.map(
        (kind) =>
          this.dataSource.query(masterBalancesSql(kind), [
            branchId,
            start,
            start,
          ]) as Promise<{ openingBalance: number }[]>,
      ),
    );
    const total = lists
      .flat()
      .reduce((s, r) => s + (Number(r.openingBalance) || 0), 0);
    return Math.round(total * 100) / 100;
  }
}
