import { CaseReadWarning } from '../rules/case-settlement.rules';
import {
  COST_SQL,
  CUSTOMER_OUTSTANDING_SQL,
  CUSTOMER_PAID_SQL,
  INSURER_OUTSTANDING_SQL,
  INSURER_PAID_SQL,
  OUTSTANDING_SQL,
  OVER_COLLECTED_SQL,
  OVER_PAID_SQL,
  PAID_SQL,
  PROFIT_SQL,
  READ_WARNING_SQL,
  REMAINING_PAYABLE_SQL,
  REVENUE_SQL,
  WARNING_COUNT_SQL,
} from './case-query.money';

describe('case-query.money', () => {
  it('doanh thu, chi phí, lãi chỉ đọc cột đã tính, không lùi về nguồn V1', () => {
    expect([REVENUE_SQL, COST_SQL, PROFIT_SQL]).toEqual([
      '"c"."revenue"',
      '"c"."cost"',
      '"c"."profit"',
    ]);
  });

  it('đã thu chỉ từ RECEIPT, không đọc cột paid_amount', () => {
    expect(PAID_SQL).toContain(`settlement_type = 'RECEIPT'`);
    expect(PAID_SQL).not.toContain('paid_amount');
  });

  it('đã thu phiếu NATIVE đọc sổ nợ V2 (khoản phải thu còn hiệu lực), phiếu KGara đọc phiếu thu chi V2', () => {
    expect(PAID_SQL).toContain(`WHEN "c"."origin" = 'NATIVE'`);
    expect(PAID_SQL).toContain('SUM(d.settled_amount) FROM debts_garage d');
    expect(PAID_SQL).toContain(`d.direction = 'RECEIVABLE'`);
    expect(PAID_SQL).toContain(`d.status <> 'VOID'`);
    expect(PAID_SQL).toContain('cashflow_vouchers_garage');
    expect(PAID_SQL).not.toContain('kgara_case_settlements');
  });

  it('đã thu theo bên: BH lọc payer BH (phiếu thu chi V2) hoặc INSURER (sổ nợ V2), KH là phần còn lại', () => {
    expect(INSURER_PAID_SQL).toContain(`party_type = 'INSURER'`);
    expect(INSURER_PAID_SQL).toContain(`= 'BH'`);
    expect(CUSTOMER_PAID_SQL).toContain(`party_type <> 'INSURER'`);
    expect(CUSTOMER_PAID_SQL).toContain(`<> 'BH'`);
  });

  it('còn thu theo bên chỉ có ở phiếu hoàn thành và khi có phần phải thu của bên đó', () => {
    expect(CUSTOMER_OUTSTANDING_SQL).toContain('customer_receivable_amount');
    expect(INSURER_OUTSTANDING_SQL).toContain('insurer_receivable_amount');
    for (const sql of [CUSTOMER_OUTSTANDING_SQL, INSURER_OUTSTANDING_SQL]) {
      expect(sql).toContain(`'COMPLETED'`);
      expect(sql).toContain('IS NOT NULL');
    }
  });

  it('còn trả và chi dư để trống khi chưa có chi phí', () => {
    for (const sql of [REMAINING_PAYABLE_SQL, OVER_PAID_SQL]) {
      expect(sql).toMatch(/^CASE WHEN "c"."cost" IS NOT NULL THEN .* END$/);
    }
  });

  it('có SQL cho mọi cảnh báo tính lúc đọc và đếm đủ cả cảnh báo đã lưu', () => {
    expect(Object.keys(READ_WARNING_SQL).sort()).toEqual(
      Object.values(CaseReadWarning).sort(),
    );
    expect(WARNING_COUNT_SQL.split('CASE WHEN EXISTS').length).toBeGreaterThan(
      1,
    );
    expect(WARNING_COUNT_SQL).toContain(
      'jsonb_array_length("c"."data_warnings")',
    );
  });

  it('chi bằng phải thu: lọc ứng viên rẻ sau hàng rào OFFSET 0 rồi mới tính chi vượt', () => {
    const sql =
      READ_WARNING_SQL[CaseReadWarning.SUSPECT_PAYMENT_EQUALS_RECEIVABLE];
    const fence = sql.indexOf('OFFSET 0');
    const candidate = sql.indexOf(
      'COALESCE("c"."total_amount_with_tax", 0) > 0',
    );
    expect(sql.startsWith('("c"."id" IN (SELECT')).toBe(true);
    expect(sql).toContain('FROM "cases_garage" "c"');
    expect(candidate).toBeGreaterThan(-1);
    expect(candidate).toBeLessThan(fence);
    // Phần chi vượt (đắt) chỉ nằm sau hàng rào.
    expect(sql.indexOf(OVER_PAID_SQL)).toBeGreaterThan(fence);
  });

  it('còn thu, thu dư ưu tiên sổ nợ từng khoản khi sổ khớp tổng và khớp đã thu', () => {
    for (const sql of [
      OUTSTANDING_SQL,
      OVER_COLLECTED_SQL,
      CUSTOMER_OUTSTANDING_SQL,
      INSURER_OUTSTANDING_SQL,
    ]) {
      expect(sql).toContain('HAVING COUNT(*) > 0');
      expect(sql).toContain('ABS(SUM(d.original_amount)');
      expect(sql).toContain('ABS(SUM(d.settled_amount)');
      // Lặp nguồn đã thu là vượt ngưỡng JIT của Postgres, danh sách chậm vài giây.
      expect(sql.split("st.settlement_type = 'RECEIPT'")).toHaveLength(2);
    }
  });

  it('còn thu chỉ có ở phiếu hoàn thành; thu dư không phụ thuộc trạng thái', () => {
    expect(OUTSTANDING_SQL).toMatch(
      /^CASE WHEN "c"."status" = 'COMPLETED' THEN .* END$/,
    );
    expect(OVER_COLLECTED_SQL).not.toContain('"c"."status"');
  });
});
