import {
  WIPE_STEPS,
  wipeAllowed,
  wipeCountSql,
  wipeDeleteSql,
} from './v1-migration.wipe';

describe('v1-migration.wipe', () => {
  const order = WIPE_STEPS.map((s) => s.table);

  it('xóa phân bổ trước sổ nợ, dòng chia và file trước phiếu', () => {
    expect(order.indexOf('debt_allocations_garage')).toBeLessThan(
      order.indexOf('debts_garage'),
    );
    expect(order.indexOf('cashflow_voucher_case_splits_garage')).toBeLessThan(
      order.indexOf('cashflow_vouchers_garage'),
    );
    expect(order.indexOf('file_attachments')).toBeLessThan(
      order.indexOf('cashflow_vouchers_garage'),
    );
  });

  it('không đụng vụ việc, khách, tiếp nhận, mua hàng, kho, audit', () => {
    for (const keep of [
      'cases_garage',
      'case_lines_garage',
      'garage_customers',
      'vehicle_receptions_garage',
      'proc_orders_garage',
      'goods_receipts_garage',
      'audit_logs',
    ])
      expect(order).not.toContain(keep);
  });

  it('file đính kèm chỉ xóa của phiếu thu chi garage không có id V1', () => {
    const files = WIPE_STEPS.find((s) => s.table === 'file_attachments')!;
    expect(wipeDeleteSql(files)).toBe(
      `DELETE FROM "file_attachments" WHERE owner_type = 'GARAGE_CASHFLOW_VOUCHER' AND owner_id NOT IN (SELECT id FROM kgara_cashflow_vouchers)`,
    );
    expect(wipeCountSql(WIPE_STEPS[1])).toBe(
      'SELECT COUNT(*)::int AS n FROM "debt_allocations_garage"',
    );
  });

  it('chỉ ghi khi có --apply và --confirm đúng tên DB, --dry-run luôn thắng', () => {
    expect(wipeAllowed([], 'erp_demo')).toBe(false);
    expect(wipeAllowed(['--apply'], 'erp_demo')).toBe(false);
    expect(wipeAllowed(['--apply', '--confirm=erp_x'], 'erp_demo')).toBe(false);
    expect(wipeAllowed(['--apply', '--confirm=erp_demo'], 'erp_demo')).toBe(
      true,
    );
    expect(
      wipeAllowed(['--apply', '--confirm=erp_demo', '--dry-run'], 'erp_demo'),
    ).toBe(false);
  });
});
