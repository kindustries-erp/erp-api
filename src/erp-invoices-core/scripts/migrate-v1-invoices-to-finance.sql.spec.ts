import {
  buildCopySql,
  buildCountSql,
  FILL_STEPS,
  MIGRATION_TABLES,
  parseDateRange,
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

  describe('lọc theo ngày hóa đơn', () => {
    const y2025 = { from: '2025-01-01', to: '2025-12-31' };

    it('đọc --from/--to và từ chối giá trị sai', () => {
      expect(
        parseDateRange(['.env.demo', '--from=2025-01-01', '--to=2025-12-31']),
      ).toEqual(y2025);
      expect(parseDateRange(['--apply'])).toEqual({});
      expect(() => parseDateRange(['--from=2025'])).toThrow('YYYY-MM-DD');
      expect(() => parseDateRange(['--from'])).toThrow('YYYY-MM-DD');
      expect(() => parseDateRange(['--to=2025-02-30'])).toThrow('YYYY-MM-DD');
      expect(() =>
        parseDateRange(['--from=2026-01-01', '--to=2025-01-01']),
      ).toThrow('sau --to');
    });

    it('hóa đơn lọc theo ngày của nó, dòng hàng theo ngày hóa đơn cha', () => {
      expect(buildCopySql(table('invoices'), ['id'], y2025)).toContain(
        "WHERE s.invoice_date >= DATE '2025-01-01' AND s.invoice_date <= DATE '2025-12-31'",
      );
      const items = buildCopySql(table('items'), ['id'], y2025);
      expect(items).toContain('p.id = s.invoice_id) AND EXISTS');
      expect(items).toContain("r.invoice_date <= DATE '2025-12-31'");
      expect(buildCountSql(table('invoices'), y2025)).toContain(
        "WHERE s.invoice_date >= DATE '2025-01-01'",
      );
    });

    it('lần ghép điều chỉnh chỉ cần cả hai hóa đơn đã ở V2', () => {
      expect(buildCopySql(table('adjustments'), ['id'], y2025)).toBe(
        buildCopySql(table('adjustments'), ['id']),
      );
    });

    it('không nhận ngày lạ khi gọi thẳng', () => {
      expect(() =>
        buildCopySql(table('invoices'), ['id'], { from: "x' OR 1=1" }),
      ).toThrow('Ngày không hợp lệ');
    });
  });

  it('chỉ điền cột trống trên các id vừa chép', () => {
    expect(FILL_STEPS.map((s) => s.label)).toEqual([
      'invoice_no_normalized',
      'pdf_fail_kind',
      'line_no',
    ]);
    for (const step of FILL_STEPS) {
      expect(step.sql).toContain('id = ANY($1::uuid[])');
      expect(step.sql).toContain(`${step.label} IS NULL`);
      expect(step.sql).not.toMatch(/UPDATE erp_/);
    }
  });
});
