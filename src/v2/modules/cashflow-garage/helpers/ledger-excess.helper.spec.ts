import {
  DEBT_EXCESS_KINDS,
  excessTotalColumns,
  isDebtExcessKind,
} from './ledger-excess.helper';

describe('ledger-excess.helper', () => {
  it('chỉ nhận ba loại đã khai báo', () => {
    expect(DEBT_EXCESS_KINDS.every(isDebtExcessKind)).toBe(true);
    expect(isDebtExcessKind('toString')).toBe(false);
    expect(isDebtExcessKind('')).toBe(false);
  });

  it('mỗi loại vượt có cột tổng và cột đếm theo phiếu', () => {
    const columns = excessTotalColumns();
    expect(columns.map(([, alias]) => alias)).toEqual([
      'overpaid',
      'overpaid_count',
      'supplier_excess',
      'supplier_excess_count',
    ]);
    expect(columns[1][0]).toContain('COUNT(DISTINCT');
  });
});
