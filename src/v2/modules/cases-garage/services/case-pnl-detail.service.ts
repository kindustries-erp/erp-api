import { Injectable } from '@nestjs/common';
import type { PeriodCasePnlRow } from '../dto/period-report.types';
import { mergeCaseDebts } from '../helpers/case-pnl-debts.helper';
import { vnToday } from './period-debt-query.helper';
import { PeriodDebtQueryService } from './period-debt-query.service';
import { PeriodPnlQueryService } from './period-pnl-query.service';

/**
 * Bộ cột "Chi tiết trong kỳ" (doanh thu, chi phí, công nợ, tuổi nợ) cho danh sách phiếu chọn sẵn.
 * Cùng nguồn với sheet của báo cáo kỳ; module khác (file đối chiếu) dùng qua lớp này.
 */
@Injectable()
export class CasePnlDetailService {
  constructor(
    private readonly pnl: PeriodPnlQueryService,
    private readonly debts: PeriodDebtQueryService,
  ) {}

  async loadForCases(
    caseIds: string[],
    asOfDate = vnToday(),
  ): Promise<PeriodCasePnlRow[]> {
    const rows = await this.pnl.loadCasePnlRowsByIds(caseIds);
    if (!rows.length) return rows;
    const debts = await this.debts.loadCaseDebtsByCaseIds(caseIds, asOfDate);
    return mergeCaseDebts(rows, debts);
  }
}
