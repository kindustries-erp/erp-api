import { cashflowNumberCondition } from './cashflow-number-search.sql';

const build = (raw: string, isExact = false) =>
  cashflowNumberCondition({ raw, isExact }, 'k');

describe('cashflowNumberCondition', () => {
  it.each(['1.500.000', '1,500,000', '1500000', '−1.500.000', '+1.500.000'])(
    'viết %s cho cùng mẫu số tiền',
    (raw) => {
      expect(build(raw)?.params.k_amt).toBe('%1500000%');
    },
  );

  it('dưới 3 chữ số chỉ tìm số hóa đơn', () => {
    const out = build('12');
    expect(out?.params).toEqual({ k_inv: '%12%' });
    expect(out?.sql).not.toContain('v.amount');
  });

  it('số hóa đơn kèm ký hiệu không so số tiền', () => {
    expect(build('C26T-45')?.params).toEqual({ k_inv: '%C26T-45%' });
  });

  it('ngoặc kép so đúng bằng', () => {
    const out = build('500000', true);
    expect(out?.params).toEqual({ k_inv: '500000', k_amt: '500000' });
    expect(out?.sql).toContain('lower(ni.invoice_no) = lower(:k_inv)');
  });

  it('chỉ lấy link còn hiệu lực và cấn trừ chưa đảo', () => {
    const sql = build('45')?.sql;
    expect(sql).toContain('nl.is_deleted = false');
    expect(sql).toContain('na.reversed_at IS NULL');
    expect(sql).toContain('na.reversal_of_id IS NULL');
  });

  it('từ khóa không có chữ số thì không áp dụng', () => {
    expect(build('công ty')).toBeNull();
  });
});
