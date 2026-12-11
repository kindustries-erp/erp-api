import {
  buildInvariantReport,
  ON_CANCELLED_CASE_SQL,
  OVERLINK_SQL,
} from './garage-bank-link-invariants.sql';

describe('garage-bank-link-invariants', () => {
  it('không vi phạm: ok = true', () => {
    const r = buildInvariantReport([], []);
    expect(r.ok).toBe(true);
    expect(r.overlinkSurplusTotal).toBe(0);
  });

  it('tính phần dư của dòng sao kê bị gắn vượt (số từ pg là chuỗi)', () => {
    const r = buildInvariantReport(
      [
        {
          bank_id: 'b1',
          voucher_type: 'RECEIPT',
          bank_amount: '2505600.00',
          linked_amount: '5011200.00',
          voucher_count: 2,
          voucher_codes: 'A, B',
        },
      ],
      [],
    );
    expect(r.ok).toBe(false);
    expect(r.overlink[0].surplus).toBe(2505600);
    expect(r.overlinkSurplusTotal).toBe(2505600);
  });

  it('phiếu PAID trên phiếu dịch vụ đã hủy làm báo cáo không ok', () => {
    const r = buildInvariantReport(
      [],
      [
        {
          voucher_code: 'PC-1',
          voucher_type: 'PAYMENT',
          amount: 173020,
          case_code: 'GR-X',
        },
      ],
    );
    expect(r.ok).toBe(false);
    expect(r.onCancelledCase).toHaveLength(1);
  });

  it('SQL chỉ là SELECT, loại phiếu đã hủy và so thu với credit, chi với debit', () => {
    for (const sql of [OVERLINK_SQL, ON_CANCELLED_CASE_SQL]) {
      expect(sql.trim().toUpperCase().startsWith('SELECT')).toBe(true);
      expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|ALTER)\b/i);
    }
    expect(OVERLINK_SQL).toContain("v.status <> 'CANCELLED'");
    expect(OVERLINK_SQL).toContain('credit_amount');
    expect(OVERLINK_SQL).toContain('debit_amount');
  });
});
