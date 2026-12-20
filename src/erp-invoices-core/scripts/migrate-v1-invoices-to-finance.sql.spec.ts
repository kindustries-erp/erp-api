import {
  buildCopySql,
  buildCountSql,
  MIGRATION_TABLES,
} from './migrate-v1-invoices-to-finance.sql';

const table = (key: string) => MIGRATION_TABLES.find((t) => t.key === key)!;

describe('migrate-v1-invoices-to-finance.sql', () => {
  it('chép theo thứ tự cha trước con: hóa đơn, dòng hàng, bù điều chỉnh', () => {
    expect(MIGRATION_TABLES.map((t) => t.target)).toEqual([
      'finance_invoices',
      'finance_invoice_items',
      'finance_invoice_adjustments',
    ]);
  });

  it('giữ id và bỏ qua dòng đã có ở V2', () => {
    const sql = buildCopySql(table('invoices'), ['id', 'invoice_no']);
    expect(sql).toContain('INSERT INTO finance_invoices ("id", "invoice_no")');
    expect(sql).toContain('SELECT s."id", s."invoice_no" FROM erp_invoices s');
    expect(sql).toContain('ON CONFLICT (id) DO NOTHING');
    expect(sql).toContain('RETURNING id');
    expect(sql).not.toContain('WHERE');
  });

  it('dòng hàng chỉ chép khi hóa đơn cha đã có ở V2', () => {
    const sql = buildCopySql(table('items'), ['id', 'invoice_id']);
    expect(sql).toContain(
      'WHERE EXISTS (SELECT 1 FROM finance_invoices p WHERE p.id = s.invoice_id)',
    );
  });

  it('bù điều chỉnh cần cả hóa đơn gốc và hóa đơn điều chỉnh ở V2', () => {
    const sql = buildCopySql(table('adjustments'), ['id']);
    expect(sql).toContain('p.id = s.original_invoice_id');
    expect(sql).toContain('p.id = s.adjusting_invoice_id');
    expect(sql).toContain('ON CONFLICT DO NOTHING');
  });

  it('từ chối danh sách cột rỗng, thiếu id hoặc tên cột lạ', () => {
    expect(() => buildCopySql(table('invoices'), [])).toThrow(
      'Không có cột chung',
    );
    expect(() => buildCopySql(table('invoices'), ['invoice_no'])).toThrow(
      'thiếu cột id',
    );
    expect(() => buildCopySql(table('invoices'), ['id', 'x"; DROP'])).toThrow(
      'Tên cột không hợp lệ',
    );
  });

  it('đếm tách được dòng đã có, sẽ chép và thiếu cha', () => {
    const sql = buildCountSql(table('items'));
    expect(sql).toContain('LEFT JOIN finance_invoice_items t ON t.id = s.id');
    expect(sql).toContain('AS already_in_v2');
    expect(sql).toContain('AS to_copy');
    expect(sql).toContain('AS missing_parent');
  });
});
