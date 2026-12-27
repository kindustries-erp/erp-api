import type { DataSource } from 'typeorm';

import {
  CASHFLOW_OVERVIEW_MONTHS_SQL,
  CASHFLOW_OVERVIEW_PURPOSES_SQL,
  CASHFLOW_OVERVIEW_TOP_OUT_SQL,
} from '../helpers/cashflow-overview.sql';
import { CashflowOverviewService } from './cashflow-overview.service';

const PERIOD = { date_from: '2026-12-01', date_to: '2026-12-26' };
const ALL = { branchId: null, sourceType: null };

function setup() {
  const query = jest.fn((sql: string, _params: unknown[]) => {
    if (sql === CASHFLOW_OVERVIEW_PURPOSES_SQL)
      return Promise.resolve([
        { purpose: 'CUSTOMER_PAYMENT', count: 3, cashIn: 300, cashOut: 0 },
        { purpose: 'SALARY', count: 1, cashIn: 0, cashOut: 80 },
        { purpose: null, count: 2, cashIn: 20, cashOut: 10 },
        { purpose: 'LA_LUNG', count: 1, cashIn: 0, cashOut: 5 },
        { purpose: 'INTERNAL_TRANSFER', count: 2, cashIn: 50, cashOut: 40 },
      ]);
    if (sql === CASHFLOW_OVERVIEW_MONTHS_SQL)
      return Promise.resolve([
        { month: '2026-11', cashIn: 10, cashOut: 0, net: 10 },
        { month: '2026-12', cashIn: 320, cashOut: 95, net: 235 },
      ]);
    if (sql === CASHFLOW_OVERVIEW_TOP_OUT_SQL) return Promise.resolve([]);
    return Promise.resolve([
      sql.includes('finance_cash_books')
        ? {
            id: 'c',
            name: 'Quỹ',
            openingBalance: 5,
            totalCredit: 0,
            totalDebit: 0,
          }
        : {
            id: 'b',
            bankName: 'NH',
            accountNumber: '01',
            openingBalance: 100,
            totalCredit: 370,
            totalDebit: 135,
          },
    ]);
  });
  return {
    query,
    service: new CashflowOverviewService({ query } as unknown as DataSource),
  };
}

describe('CashflowOverviewService', () => {
  it('thu chi bỏ chuyển nội bộ, số dư vẫn gồm chuyển nội bộ', async () => {
    const out = await setup().service.overview(PERIOD, ALL);
    expect(out.totals).toEqual({ cashIn: 320, cashOut: 95, count: 7 });
    expect(out.openingBalance).toBe(105);
    expect(out.closingBalance).toBe(340);
  });

  it('mục đích trống và mã lạ dồn về một dòng chưa phân loại ở cuối', async () => {
    const out = await setup().service.overview(PERIOD, ALL);
    expect(out.purposesOut).toEqual([
      { purpose: 'SALARY', amount: 80 },
      { purpose: null, amount: 15 },
    ]);
    expect(out.purposesIn.at(-1)).toEqual({ purpose: null, amount: 20 });
    expect(out.unclassifiedCount).toBe(3);
  });

  it('số dư từng tháng tính lùi từ cuối kỳ', async () => {
    const { months } = await setup().service.overview(PERIOD, ALL);
    expect(months).toHaveLength(12);
    expect(months[11].balance).toBe(340);
    expect(months[10].balance).toBe(105);
    expect(months[9].balance).toBe(95);
  });

  it('chỉ có quyền ngân hàng thì không đọc sổ quỹ', async () => {
    const { service, query } = setup();
    const out = await service.overview(PERIOD, {
      branchId: 'b-1',
      sourceType: 'BANK',
    });
    expect(out.accounts.map((a) => a.id)).toEqual(['b']);
    expect(query).toHaveBeenCalledWith(CASHFLOW_OVERVIEW_PURPOSES_SQL, [
      '2026-12-01',
      '2026-12-26',
      'b-1',
      'BANK',
    ]);
    expect(
      query.mock.calls.some(([sql]) => sql.includes('FROM finance_cash_books')),
    ).toBe(false);
  });

  it('có kỳ so sánh thì trả thêm tổng kỳ đó', async () => {
    const { service } = setup();
    expect((await service.overview(PERIOD, ALL)).compare).toBeNull();
    const out = await service.overview(
      { ...PERIOD, compare_from: '2026-11-01', compare_to: '2026-11-26' },
      ALL,
    );
    expect(out.compare).toEqual({ cashIn: 320, cashOut: 95, count: 7 });
  });
});
