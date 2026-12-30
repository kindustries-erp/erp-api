import {
  invoiceLineSourceParams,
  invoiceLineSourceSql,
} from './invoice-line-source.sql';
import {
  INVOICE_LINE_COLUMNS,
  INVOICE_LINE_SEARCH_COLUMNS,
  INVOICE_LINE_SUMMARY_COLUMNS,
} from './invoice-line-columns';

const placeholders = (sql: string) =>
  [...new Set(sql.match(/:[a-z]\w*/gi) ?? [])].map((p) => p.slice(1)).sort();

describe('Nguồn SQL của dòng hàng hóa đơn', () => {
  it('chỉ lọc theo chiều và MST khi có, tham số khớp câu SQL', () => {
    for (const scope of [
      {},
      { direction: 'OUT' },
      { direction: 'IN', partnerTaxCode: '0300000001' },
    ]) {
      expect(placeholders(invoiceLineSourceSql(scope))).toEqual(
        Object.keys(invoiceLineSourceParams(scope)).sort(),
      );
    }
  });

  it('không nhúng giá trị của người dùng vào câu SQL, luôn bỏ hóa đơn đã xóa', () => {
    const sql = invoiceLineSourceSql({ partnerTaxCode: "x' OR 1=1" });
    expect(sql).not.toContain('OR 1=1');
    expect(sql).toContain('e.is_deleted = false');
  });

  it('mọi cột lọc, tổng và tìm kiếm đều có trong nguồn', () => {
    const sql = invoiceLineSourceSql({});
    const output = sql.slice(sql.lastIndexOf('SELECT r.id'));
    const used = [
      ...Object.values(INVOICE_LINE_COLUMNS).map((c) => c.sql),
      ...INVOICE_LINE_SUMMARY_COLUMNS.map((c) => c.sql),
      ...INVOICE_LINE_SEARCH_COLUMNS,
    ].flatMap((expr) => expr.match(/\bl\.\w+/g) ?? []);
    for (const column of used) {
      expect(output).toMatch(new RegExp(`\\b${column.slice(2)}\\b`));
    }
  });

  it('cột tổng chỉ cộng dòng của hóa đơn còn hiệu lực', () => {
    for (const { sql } of INVOICE_LINE_SUMMARY_COLUMNS) {
      expect(sql).toContain('WHEN l.is_counted');
    }
  });

  it('tên đối tác bán ra lấy khách cá nhân khi không có tên đơn vị', () => {
    expect(invoiceLineSourceSql({})).toContain(
      "COALESCE(NULLIF(TRIM(e.buyer_name), ''), e.buyer_personal_name)",
    );
  });
});
