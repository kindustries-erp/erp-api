import { CASHFLOW_MANAGEMENT_SEARCH } from './cashflow-management-columns';
import { cashflowSearchCondition } from './cashflow-search.sql';

describe('cashflowSearchCondition', () => {
  const sql = cashflowSearchCondition({ text: '$1', amount: '$2' });

  it('tìm theo mọi trường chữ của ô tìm kiếm và số tiền', () => {
    for (const column of CASHFLOW_MANAGEMENT_SEARCH) {
      expect(sql).toContain(`${column} ILIKE $1`);
    }
    expect(sql).toContain('ILIKE $1');
    expect(sql).toContain('$2');
  });
});
