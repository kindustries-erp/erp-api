jest.mock('../legacy-source/legacy-period-workbook.port', () => ({
  ...jest.requireActual('../legacy-source/legacy-period-workbook.port'),
  buildLegacyPeriodWorkbook: jest.fn().mockResolvedValue(Buffer.from('xlsx')),
}));

import { buildLegacyPeriodWorkbook } from '../legacy-source/legacy-period-workbook.port';
import {
  PeriodReportBuilderService,
  resolveSections,
} from './period-report-builder.service';

const built = buildLegacyPeriodWorkbook as jest.Mock;
const NOW = new Date('2026-12-01T03:00:00Z');

function setup() {
  const debts = {
    loadPeriod: jest.fn().mockResolvedValue({
      customerRows: ['c'],
      supplierRows: ['s'],
      customerSections: ['g'],
    }),
    loadOpen: jest
      .fn()
      .mockResolvedValue({ customerRows: ['oc'], supplierRows: ['os'] }),
  };
  const pnl = { loadMonthly: jest.fn().mockResolvedValue(['m']) };
  const cashflow = {
    load: jest.fn().mockResolvedValue({ vouchers: ['v'], totals: {} }),
    loadPrevious: jest.fn().mockResolvedValue({ range: {} }),
  };
  const findOne = jest
    .fn()
    .mockResolvedValue({ id: 'b1', name: 'Chi nhánh 1' });
  const service = new PeriodReportBuilderService(
    { manager: { findOne } } as never,
    debts as never,
    pnl as never,
    cashflow as never,
  );
  return { service, debts, pnl, cashflow, findOne };
}

describe('PeriodReportBuilderService', () => {
  beforeEach(() => built.mockClear());

  it('resolveSections: thiếu thì đủ 6 mục; giữ thứ tự chuẩn', () => {
    expect(resolveSections()).toHaveLength(6);
    expect(resolveSections(['cashflow', 'pnl'])).toEqual(['pnl', 'cashflow']);
  });

  it('đủ mục: tải mọi nguồn, kỳ trước, tên chi nhánh ERP, báo tiến độ tới 100', async () => {
    const t = setup();
    const progress = jest.fn();
    const out = await t.service.build(
      'b1',
      { from: '2026-11-01', to: '2026-11-30' },
      progress,
      NOW,
    );
    expect(out.toString()).toBe('xlsx');
    expect(t.debts.loadPeriod).toHaveBeenCalledWith(
      { branchId: 'b1', from: '2026-11-01', to: '2026-11-30' },
      '2026-12-01',
    );
    expect(t.debts.loadOpen).toHaveBeenCalledWith('b1');
    expect(t.pnl.loadMonthly).toHaveBeenCalledWith(
      { year: 2026, month: 11 },
      12,
    );
    expect(t.cashflow.loadPrevious).toHaveBeenCalledWith({
      from: '2026-11-01',
      to: '2026-11-30',
      branchId: 'b1',
    });
    expect(built.mock.calls[0][0]).toMatchObject({
      branchLabel: 'Chi nhánh 1',
      pnlPeriodSize: 1,
      vouchers: ['v'],
      customerSections: ['g'],
      openCustomerRows: ['oc'],
      pnlMonths: ['m'],
      asOfDate: NOW,
    });
    expect(progress).toHaveBeenLastCalledWith(100, 100, 'Hoàn tất.');
  });

  it('chỉ Lãi lỗ: không tải công nợ, thu chi, kỳ trước; không có chi nhánh thì không tra tên', async () => {
    const t = setup();
    await t.service.build(
      undefined,
      { from: '2026-07-01', to: '2026-09-30', sections: ['pnl'] },
      undefined,
      NOW,
    );
    expect(t.debts.loadPeriod).not.toHaveBeenCalled();
    expect(t.debts.loadOpen).not.toHaveBeenCalled();
    expect(t.cashflow.load).not.toHaveBeenCalled();
    expect(t.cashflow.loadPrevious).not.toHaveBeenCalled();
    expect(t.findOne).not.toHaveBeenCalled();
    expect(t.pnl.loadMonthly).toHaveBeenCalledWith(
      { year: 2026, month: 9 },
      12,
    );
    expect(built.mock.calls[0][0]).toMatchObject({
      sections: ['pnl'],
      pnlPeriodSize: 3,
      vouchers: [],
      customerRows: [],
    });
  });

  it('chỉ Nợ quá hạn: chỉ tải nợ còn mở; thiếu kỳ thì công nợ kỳ tính từ mốc theo dõi', async () => {
    const t = setup();
    await t.service.build('b1', { sections: ['overdue'] }, undefined, NOW);
    expect(t.debts.loadOpen).toHaveBeenCalledWith('b1');
    expect(t.debts.loadPeriod).not.toHaveBeenCalled();
    expect(t.pnl.loadMonthly).not.toHaveBeenCalled();

    await t.service.build('b1', { sections: ['receivables'] }, undefined, NOW);
    expect(t.debts.loadPeriod).toHaveBeenCalledWith(
      { branchId: 'b1', from: '2026-07-01', to: undefined },
      '2026-12-01',
    );
  });
});
