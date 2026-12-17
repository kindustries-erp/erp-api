import type {
  PeriodDebtPlateRow,
  PeriodOpexSummary,
  PeriodReportSectionKey,
} from '../../dto/period-report.types';
import { buildPnlMonthRow, monthWindow } from '../../helpers/period-pnl.helper';
import { buildPeriodDebtGroups } from '../../helpers/period-debt-groups.helper';
import {
  resolvePnlWindow,
  toPeriodReportData,
  type PeriodWorkbookInput,
} from './period-workbook.adapter';

const empty = { total: 0, items: [] };
const opex: PeriodOpexSummary = {
  directCost: empty,
  selling: empty,
  opex: {
    total: 50,
    items: [{ categoryKey: 'NHAN_SU', categoryName: 'Nhân sự', amount: 50 }],
  },
  financial: empty,
  commission: empty,
};
const seg = { caseCount: 1, revenue: 100, cogs: 40 };
const pnlMonths = monthWindow({ year: 2026, month: 11 }, 12).map((m) =>
  buildPnlMonthRow(
    m,
    {
      caseCount: 3,
      revenue: 300,
      cogs: 120,
      kyGui: seg,
      suaChuaChung: seg,
      oj: seg,
    },
    opex,
  ),
);

const plate = (licensePlate: string): PeriodDebtPlateRow => ({
  licensePlate,
  partnerCode: 'KH1',
  partnerName: 'Khách A',
  caseCount: 1,
  totalAmount: 1000,
  paidAmount: 400,
  balanceAmount: 600,
  aging0_30: 600,
  aging31_60: 0,
  aging61_90: 0,
  agingOver90: 0,
  maxAgingDays: 10,
  latestDate: '2026-11-20',
  oldestDate: '2026-11-20',
});

const customerSections = buildPeriodDebtGroups({
  rows: [
    {
      caseId: 'c1',
      partyType: 'CUSTOMER',
      licensePlate: '51A-1',
      caseCode: 'GR-1',
      customerCode: 'KH1',
      customerName: 'Khách A',
      originalAmount: 1000,
      settledAmount: 400,
      balanceAmount: 600,
      dueDate: '2026-11-20',
    },
  ],
  invoiceInfo: new Map(),
  payableCost: new Map([['c1', 300]]),
  asOfDate: '2026-12-01',
});

const input = (sections: PeriodReportSectionKey[]): PeriodWorkbookInput => ({
  sections,
  from: '2026-11-01',
  to: '2026-11-30',
  asOfDate: new Date('2026-12-01T03:00:00Z'),
  branchLabel: 'Chi nhánh 1',
  pnlMonths,
  pnlPeriodSize: 1,
  vouchers: [
    {
      voucherCode: 'PT-1',
      transDate: '2026-11-05',
      type: 'RECEIPT',
      paymentStatus: null,
      paymentContent: 'Thu tiền',
      partnerName: 'Khách A',
      licensePlate: '51A-1',
      soChungTu: 'GR-1',
      paymentMethod: 'CASH',
      note: '',
      amount: 400,
      category: 'ACTUAL_IN',
    },
  ],
  customerRows: [plate('51A-1')],
  supplierRows: [plate('51A-1')],
  customerSections,
  openCustomerRows: [plate('51A-1')],
  openSupplierRows: [],
});

describe('period-workbook.adapter', () => {
  it('cửa sổ lãi lỗ: tháng thì 12 tháng, quý trọn thì 4 quý', () => {
    expect(resolvePnlWindow('2026-11-01', '2026-11-30')).toEqual({
      end: { year: 2026, month: 11 },
      size: 1,
      months: 12,
    });
    expect(resolvePnlWindow('2026-07-01', '2026-09-30')).toEqual({
      end: { year: 2026, month: 9 },
      size: 3,
      months: 12,
    });
  });

  it('đổi sang dữ liệu sheet: ngày định dạng hiển thị, gom kỳ lãi lỗ, đơn vị biểu đồ', () => {
    const data = toPeriodReportData({
      ...input(['overview']),
      pnlPeriodSize: 3,
    });
    expect(data.customerSections?.[1].cases[0].completedDate).toMatch(
      /^20\/11\/2026$/,
    );
    expect(data.pnlMonths).toHaveLength(4);
    expect(data.pnlMonths[3]).toMatchObject({ revenue: 900, periodMonths: 3 });
    expect(data.bucketUnit).toBe('week');
    expect(data.reportSections).toEqual(['overview']);
    expect(data.previousPeriod).toBeUndefined();
  });
});
