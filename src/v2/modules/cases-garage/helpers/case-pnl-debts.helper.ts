import type {
  PeriodCasePnlRow,
  PeriodUnifiedDebtCaseRow,
} from '../dto/period-report.types';

/**
 * Gắn công nợ và tuổi nợ (phải thu, phải trả) vào dòng "Chi tiết trong kỳ". Dùng chung cho báo cáo kỳ và
 * file đối chiếu để hai nơi ra cùng một bộ cột. Phiếu không có sổ nợ giữ nguyên dòng.
 */
export function mergeCaseDebts(
  rows: PeriodCasePnlRow[],
  debts: Map<string, PeriodUnifiedDebtCaseRow>,
): PeriodCasePnlRow[] {
  return rows.map((r) => {
    const d = r.caseId ? debts.get(r.caseId) : undefined;
    if (!d) return r;
    return {
      ...r,
      customerGroup: d.customerGroup,
      supplierName: d.supplierName,
      receivableTotal: d.receivableTotal,
      receivablePaid: d.receivablePaid,
      receivableBalance: d.receivableBalance,
      recAging0_30: d.recAging0_30,
      recAging31_60: d.recAging31_60,
      recAging61_90: d.recAging61_90,
      recAgingOver90: d.recAgingOver90,
      recMaxAgingDays: d.recMaxAgingDays,
      payableTotal: d.payableTotal,
      payablePaid: d.payablePaid,
      payableBalance: d.payableBalance,
      payAging0_30: d.payAging0_30,
      payAging31_60: d.payAging31_60,
      payAging61_90: d.payAging61_90,
      payAgingOver90: d.payAgingOver90,
      payMaxAgingDays: d.payMaxAgingDays,
    };
  });
}
