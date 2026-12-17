import { planStoredCase } from './legacy-case-backfill.source';

const row = {
  status: 'COMPLETED',
  v1_raw: { TongTienThanhToan: 1000, TienThue: 0 },
  gp_found: true,
  gp_revenue: '900',
  gp_cost: '400',
  gp_journal: [{ TaiKhoanNoCode: '521', ChiPhi: 100 }],
  v1_receipts: '250',
  total_amount_with_tax: '1000.00',
  overrides: {},
};

describe('planStoredCase', () => {
  it('ghép lãi gộp và cấn trừ của dòng đọc được vào quy tắc V2', () => {
    const { patch } = planStoredCase(row, []);

    expect(patch).toMatchObject({
      revenue: '800.00',
      cost: '300.00',
      profit: '500.00',
      paidAmount: '250.00',
      outstandingAmount: '750.00',
    });
  });

  it('không có dòng lãi gộp thì chi phí là 0', () => {
    const { patch } = planStoredCase({ ...row, gp_found: null }, []);

    expect(patch.cost).toBe('0.00');
  });

  it('bỏ dòng nhập tay và dòng KGara đã xóa khỏi đầu vào cảnh báo', () => {
    const part = {
      external_id: 'L1',
      external_deleted_at: null,
      product_type_code: 'PT',
      amount_before_tax: '500',
      cost_allocation_type: null,
    };
    const input = { ...row, gp_found: null };

    expect(planStoredCase(input, [part]).patch.dataWarnings).toContain(
      'COST_MISSING',
    );
    expect(
      planStoredCase(input, [
        { ...part, external_id: null },
        { ...part, external_deleted_at: new Date() },
      ]).patch.dataWarnings,
    ).not.toContain('COST_MISSING');
  });
});
