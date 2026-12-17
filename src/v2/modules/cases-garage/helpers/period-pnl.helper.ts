import type {
  PeriodMonthRef,
  PeriodOpexSummary,
  PeriodPnlCaseTotals,
  PeriodPnlLineItem,
  PeriodPnlMonthRow,
} from '../dto/period-report.types';

/** Hoa hồng Sale: 10% lợi nhuận trước hoa hồng, nhân tỷ lệ lãi gộp ký gửi. */
const SALE_COMMISSION_RATE = 0.1;
/** Hoa hồng DV: 10% lợi nhuận ròng. */
const DV_COMMISSION_RATE = 0.1;

const vnd = (n: number) => n.toLocaleString('vi-VN');

/** `count` tháng liên tiếp kết thúc ở `end`, cũ đến mới. */
export function monthWindow(end: PeriodMonthRef, count = 12): PeriodMonthRef[] {
  return Array.from({ length: count }, (_, i) => {
    const index = end.year * 12 + (end.month - 1) - (count - 1 - i);
    return { year: Math.floor(index / 12), month: (index % 12) + 1 };
  });
}

/** Khóa `YYYY-MM` của một tháng. */
export const monthKey = (ref: PeriodMonthRef) =>
  `${ref.year}-${String(ref.month).padStart(2, '0')}`;

/**
 * Lãi lỗ một tháng, cùng công thức `GaragePnlService.getPnlReport` của V1. Doanh thu, giá vốn từ phiếu
 * lấy theo quy tắc V2 (`cases_garage`); chi phí nhập tay lấy từ opex V2. Hoa hồng Sale và DV tính tự động.
 */
export function buildPnlMonthRow(
  ref: PeriodMonthRef,
  cases: PeriodPnlCaseTotals,
  opex: PeriodOpexSummary,
): PeriodPnlMonthRow {
  const revenue = cases.revenue;
  const cogsDirect = cases.cogs;
  const cogs = cogsDirect + opex.directCost.total;
  const grossProfit = revenue - cogs;
  const netBeforeCommission = grossProfit - opex.opex.total;

  const kyGuiGrossProfit = cases.kyGui.revenue - cases.kyGui.cogs;
  const kyGuiRate =
    grossProfit > 0 && kyGuiGrossProfit > 0
      ? (kyGuiGrossProfit / grossProfit) * 100
      : 0;
  const saleCommission =
    netBeforeCommission > 0
      ? Math.round(
          netBeforeCommission * (kyGuiRate / 100) * SALE_COMMISSION_RATE,
        )
      : 0;

  const hhbhTotal = opex.selling.total;
  const netProfit =
    grossProfit -
    (saleCommission + hhbhTotal) -
    opex.opex.total -
    opex.financial.total;
  const dvCommission =
    netProfit > 0 ? Math.round(netProfit * DV_COMMISSION_RATE) : 0;
  const manual = opex.commission.items.filter(
    (i) => i.categoryKey !== 'HOA_HONG_SALE' && i.categoryKey !== 'HOA_HONG_DV',
  );
  const manualTotal = manual.reduce((acc, i) => acc + i.amount, 0);

  const commissionItems: PeriodPnlLineItem[] = [
    {
      categoryKey: 'RATE_LAI_GOP_KY_GUI',
      categoryName: 'Tỷ lệ lãi gộp ký gửi / Lãi gộp',
      amount: kyGuiRate,
      note: `Lãi gộp Ký gửi: ${vnd(kyGuiGrossProfit)} đ / Tổng lãi gộp: ${vnd(grossProfit)} đ`,
    },
    {
      categoryKey: 'HOA_HONG_SALE',
      categoryName: 'Hoa hồng cho Sale (10%)',
      amount: saleCommission,
      note: 'Tính trên 10% của Lợi nhuận ròng theo Tỷ lệ lợi nhuận gộp do ký gửi / tổng lợi nhuận gộp',
    },
    {
      categoryKey: 'HOA_HONG_DV',
      categoryName: 'Hoa hồng cho DV (10%)',
      amount: dvCommission,
      note: 'Tính trên 10% Lợi nhuận ròng sau khi trừ hoa hồng Sale',
    },
    ...manual,
  ];

  const other = {
    caseCount:
      cases.caseCount -
      cases.kyGui.caseCount -
      cases.suaChuaChung.caseCount -
      cases.oj.caseCount,
    revenue:
      revenue -
      cases.kyGui.revenue -
      cases.suaChuaChung.revenue -
      cases.oj.revenue,
    cogs:
      cogsDirect - cases.kyGui.cogs - cases.suaChuaChung.cogs - cases.oj.cogs,
  };

  return {
    year: ref.year,
    month: ref.month,
    revenue,
    cogs,
    cogsDirect,
    cogsAdjustmentItems: opex.directCost.items,
    revenueSegments: [
      { key: 'KY_GUI', label: 'Ký gửi / Nội bộ', ...cases.kyGui },
      { key: 'SUA_CHUA_CHUNG', label: 'Sửa chữa chung', ...cases.suaChuaChung },
      { key: 'OJ', label: 'OJ', ...cases.oj },
      { key: 'KHAC', label: 'Khác', ...other },
    ],
    grossProfit,
    grossMarginRate: revenue > 0 ? (grossProfit / revenue) * 100 : 0,
    opexTotal: opex.opex.total,
    opexItems: opex.opex.items,
    financialTotal: opex.financial.total,
    financialItems: opex.financial.items,
    netBeforeCommission,
    hhbhTotal,
    commissionTotal: saleCommission + dvCommission + manualTotal,
    commissionItems,
    netAfterCommission: netProfit - dvCommission - manualTotal,
  };
}
