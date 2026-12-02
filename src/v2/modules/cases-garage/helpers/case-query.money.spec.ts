import { CaseReadWarning } from '../rules/case-settlement.rules';
import {
  COST_SQL,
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

  it('còn thu chỉ có ở phiếu hoàn thành; thu dư không phụ thuộc trạng thái', () => {
    expect(OUTSTANDING_SQL).toMatch(
      /^CASE WHEN "c"."status" = 'COMPLETED' THEN .* END$/,
    );
    expect(OVER_COLLECTED_SQL).not.toContain('"c"."status"');
  });
});
