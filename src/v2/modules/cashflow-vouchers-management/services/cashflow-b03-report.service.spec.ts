import type { DataSource } from 'typeorm';

import { B03_FLOWS_SQL } from '../helpers/cashflow-b03.sql';
import { CashflowB03ReportService } from './cashflow-b03-report.service';

function setup() {
  const query = jest.fn((sql: string) => {
    if (sql === B03_FLOWS_SQL) {
      return Promise.resolve([
        { month: 12, purpose: 'CUSTOMER_PAYMENT', cashIn: '300', cashOut: '0' },
      ]);
    }
    return Promise.resolve(
      sql.includes('finance_cash_books')
        ? [{ openingBalance: 50 }]
        : [{ openingBalance: 100 }, { openingBalance: 25.5 }],
    );
  });
  const svc = new CashflowB03ReportService({
    query,
  } as unknown as DataSource);
  return { svc, query };
}

describe('CashflowB03ReportService', () => {
  it('số dư đầu năm cộng cả TK ngân hàng và sổ quỹ; tham số bind theo năm và chi nhánh', async () => {
    const { svc, query } = setup();
    const out = await svc.report({ year: 2026, branchId: 'b-dt' });
    expect(out).toMatchObject({ form: 'B03-DNN', regime: 'TT133' });
    expect(out.rows.find((r) => r.code === '60')?.total).toBe(175.5);
    expect(out.rows.find((r) => r.code === '70')?.total).toBe(475.5);
    expect(query).toHaveBeenCalledWith(B03_FLOWS_SQL, [
      '2026-01-01',
      'b-dt',
      null,
    ]);
    expect(query).toHaveBeenCalledWith(expect.any(String), [
      'b-dt',
      '2026-01-01',
      '2026-01-01',
    ]);
  });

  it('chỉ được xem ngân hàng thì không cộng sổ quỹ', async () => {
    const { svc, query } = setup();
    const out = await svc.report({
      year: 2026,
      sourceType: 'BANK',
      regime: 'TT200',
    });
    expect(out).toMatchObject({ form: 'B03-DN', regime: 'TT200' });
    expect(out.rows.find((r) => r.code === '60')?.total).toBe(125.5);
    expect(query).toHaveBeenCalledWith(B03_FLOWS_SQL, [
      '2026-01-01',
      null,
      'BANK',
    ]);
    expect(query).toHaveBeenCalledTimes(2);
  });
});
