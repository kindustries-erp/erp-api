import {
  PAYMENT_BY_CASE_JOIN,
  buildCasePayableExprs,
  buildPayableExprs,
} from './garage-payable-settlement.helper';

describe('garage-payable-settlement.helper', () => {
  const cost = 'COALESCE("gp"."chi_phi", "c"."chi_phi", 0)::numeric';

  it('join chỉ gộp PAYMENT theo case_id và nối qua c.id', () => {
    expect(PAYMENT_BY_CASE_JOIN).toContain(`"settlement_type" = 'PAYMENT'`);
    expect(PAYMENT_BY_CASE_JOIN).toContain('GROUP BY "case_id"');
    expect(PAYMENT_BY_CASE_JOIN).toContain('"pay"."case_id" = "c"."id"');
  });

  it('paid = 0 khi không có PAYMENT, balance = max(0, cost - paid) theo từng vụ việc', () => {
    const { paidExpr, balanceExpr } = buildPayableExprs(cost);
    expect(paidExpr).toBe('COALESCE("pay"."paid", 0)::numeric');
    expect(balanceExpr).toBe(`GREATEST(${cost} - ${paidExpr}, 0)`);
  });

  it('chỉ giữ vụ việc có chi phí > 0, vụ chi phí 0 dù đã chi cũng bị loại', () => {
    const { hasPayableCondition, paidExpr } = buildPayableExprs(cost);
    expect(hasPayableCondition).toBe(`(${cost} > 0)`);
    expect(hasPayableCondition).not.toContain(paidExpr);
  });

  it('màn công nợ V1: phải trả không gồm HH chung, đã chi cộng phiếu 6.1, 6.2, trả dư không âm', () => {
    const exprs = buildCasePayableExprs('"c"."chi_phi"');

    expect(exprs.costExpr).toBe('("c"."chi_phi")::numeric');
    expect(exprs.paidExpr).not.toContain('TienFeedback');
    expect(exprs.paidExpr).not.toContain('6.3. HH chung');
    expect(exprs.paidExpr).toContain('"pay"."paid"');
    expect(exprs.paidExpr).toContain('"kgara_cashflow_vouchers"');
    expect(exprs.paidExpr).toContain('"commission_settlements_garage"');
    expect(exprs.balanceExpr).toBe(
      `GREATEST(${exprs.costExpr} - ${exprs.paidExpr}, 0)`,
    );
    expect(exprs.hasPayableCondition).toBe(`(${exprs.costExpr} > 0)`);
  });
});
