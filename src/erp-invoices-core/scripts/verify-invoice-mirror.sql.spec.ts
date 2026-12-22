import {
  buildChecksumSql,
  buildInvoiceDriftCountSql,
  buildInvoiceDriftSql,
  buildItemDriftCountSql,
  COUNTS_SQL,
} from './verify-invoice-mirror.sql';

describe('verify-invoice-mirror.sql', () => {
  it('so cột Cổng quản theo id chung bằng IS DISTINCT FROM (null an toàn)', () => {
    const sql = buildInvoiceDriftSql(['total_amount', 'xml_file_key']);
    expect(sql).toContain('JOIN erp_invoices v ON v.id = f.id');
    expect(sql).toContain(
      '(f."total_amount", f."xml_file_key") IS DISTINCT FROM (v."total_amount", v."xml_file_key")',
    );
    expect(sql).toContain('LIMIT $1');
    expect(buildInvoiceDriftCountSql(['total_amount'])).toContain(
      'count(*)::int AS lech',
    );
  });

  it('dòng hàng: thiếu, thừa, lệch', () => {
    const sql = buildItemDriftCountSql(['total_amount']);
    expect(sql).toContain('dong_thieu_o_v1');
    expect(sql).toContain('dong_thua_o_v1');
    expect(sql).toContain('dong_lech');
  });

  it('checksum hai bên cùng thứ tự id; đếm hóa đơn chỉ có một bên', () => {
    expect(buildChecksumSql(['total_amount'])).toContain('ORDER BY f.id');
    expect(COUNTS_SQL).toContain('chi_co_o_v2');
    expect(COUNTS_SQL).toContain('chi_co_o_v1');
  });

  it('từ chối tên cột lạ', () => {
    expect(() => buildInvoiceDriftSql(['x; drop'])).toThrow(
      'Tên cột không hợp lệ',
    );
  });
});
