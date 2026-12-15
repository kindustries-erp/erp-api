import type {
  PeriodOpexSummary,
  PeriodPnlCaseTotals,
} from '../dto/period-report.types';
import { buildPnlMonthRow, monthKey, monthWindow } from './period-pnl.helper';

const cases: PeriodPnlCaseTotals = {
  caseCount: 5,
  revenue: 1000,
  cogs: 600,
  kyGui: { caseCount: 2, revenue: 400, cogs: 200 },
  suaChuaChung: { caseCount: 1, revenue: 300, cogs: 200 },
  oj: { caseCount: 1, revenue: 100, cogs: 100 },
};

const group = (total: number, key = 'X') => ({
  total,
  items: total ? [{ categoryKey: key, categoryName: key, amount: total }] : [],
});

const opex: PeriodOpexSummary = {
  directCost: group(50, 'VAT_TU_TIEU_HAO'),
  selling: group(20, 'HHBH'),
  opex: group(100, 'NHAN_SU'),
  financial: group(10, 'LAI_VAY'),
  commission: group(5, 'HOA_HONG_KHAC'),
};

describe('period-pnl.helper', () => {
  it('monthWindow: 12 tháng kết thúc ở tháng cuối, qua năm', () => {
    const w = monthWindow({ year: 2026, month: 2 }, 3);
    expect(w).toEqual([
      { year: 2025, month: 12 },
      { year: 2026, month: 1 },
      { year: 2026, month: 2 },
    ]);
    expect(monthWindow({ year: 2026, month: 11 })).toHaveLength(12);
    expect(monthKey({ year: 2026, month: 7 })).toBe('2026-07');
  });

  it('cùng công thức V1: giá vốn, lãi gộp, hoa hồng Sale và DV, lợi nhuận sau hoa hồng', () => {
    const row = buildPnlMonthRow({ year: 2026, month: 11 }, cases, opex);
    expect(row).toMatchObject({
      year: 2026,
      month: 11,
      revenue: 1000,
      cogsDirect: 600,
      cogs: 650,
      grossProfit: 350,
      grossMarginRate: 35,
      opexTotal: 100,
      financialTotal: 10,
      netBeforeCommission: 250,
      hhbhTotal: 20,
      // Sale = round(250 × (200/350) × 10%) = 14; ròng = 350 − 34 − 100 − 10 = 206; DV = 21
      commissionTotal: 40,
      netAfterCommission: 180,
    });
    expect(row.commissionItems.map((i) => [i.categoryKey, i.amount])).toEqual([
      ['RATE_LAI_GOP_KY_GUI', (200 / 350) * 100],
      ['HOA_HONG_SALE', 14],
      ['HOA_HONG_DV', 21],
      ['HOA_HONG_KHAC', 5],
    ]);
    expect(row.cogsAdjustmentItems[0].categoryKey).toBe('VAT_TU_TIEU_HAO');
  });

  it('nhóm Khác là phần còn lại nên tổng nhóm bằng tổng phiếu', () => {
    const row = buildPnlMonthRow({ year: 2026, month: 11 }, cases, opex);
    expect(
      row.revenueSegments.map((s) => [s.key, s.caseCount, s.revenue, s.cogs]),
    ).toEqual([
      ['KY_GUI', 2, 400, 200],
      ['SUA_CHUA_CHUNG', 1, 300, 200],
      ['OJ', 1, 100, 100],
      ['KHAC', 1, 200, 100],
    ]);
  });

  it('lỗ thì không có hoa hồng tự động; bỏ dòng SALE, DV nhập tay cũ', () => {
    const row = buildPnlMonthRow(
      { year: 2026, month: 11 },
      { ...cases, revenue: 500, cogs: 600 },
      {
        ...opex,
        commission: {
          total: 9,
          items: [
            { categoryKey: 'HOA_HONG_SALE', categoryName: 'cũ', amount: 4 },
            { categoryKey: 'HOA_HONG_KHAC', categoryName: 'khác', amount: 5 },
          ],
        },
      },
    );
    expect(row.grossProfit).toBe(-150);
    expect(row.commissionItems.map((i) => [i.categoryKey, i.amount])).toEqual([
      ['RATE_LAI_GOP_KY_GUI', 0],
      ['HOA_HONG_SALE', 0],
      ['HOA_HONG_DV', 0],
      ['HOA_HONG_KHAC', 5],
    ]);
    expect(row.netAfterCommission).toBe(-150 - 20 - 100 - 10 - 5);
    expect(row.grossMarginRate).toBe(-30);
  });

  it('không có doanh thu thì tỷ lệ lãi gộp 0', () => {
    const zero = { caseCount: 0, revenue: 0, cogs: 0 };
    const row = buildPnlMonthRow(
      { year: 2026, month: 1 },
      { ...zero, kyGui: zero, suaChuaChung: zero, oj: zero },
      opex,
    );
    expect(row.grossMarginRate).toBe(0);
  });
});
