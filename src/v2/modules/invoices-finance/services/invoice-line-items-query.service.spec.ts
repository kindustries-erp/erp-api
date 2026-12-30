import { DataSource } from 'typeorm';

import { InvoiceLineItemsQueryService } from './invoice-line-items-query.service';
import { InvoiceLinesQueryService } from './invoice-lines-query.service';

/** Query builder thật của TypeORM, chỉ chặn lệnh gửi xuống DB. */
function setup(answer: (sql: string) => unknown[] = () => []) {
  const dataSource = new DataSource({ type: 'postgres', entities: [] });
  const calls: { sql: string; params: unknown[] }[] = [];
  jest.spyOn(dataSource, 'createQueryRunner').mockReturnValue({
    query: async (sql: string, params: unknown[], structured?: boolean) => {
      calls.push({ sql, params });
      const records = answer(sql);
      return structured ? { records } : records;
    },
    release: async () => undefined,
    connection: dataSource,
    manager: dataSource.manager,
    data: {},
  } as never);
  const lines = new InvoiceLinesQueryService(dataSource);
  return { service: new InvoiceLineItemsQueryService(lines), calls };
}

const rowsSql = (calls: { sql: string }[]) =>
  calls.find(({ sql }) => sql.startsWith('SELECT g.*'))!.sql;

describe('InvoiceLineItemsQueryService', () => {
  it('gom theo mã, tên, ĐVT không phân biệt hoa thường, chỉ lấy HĐ còn hiệu lực', async () => {
    const { service, calls } = setup();
    await service.findAll({
      direction: 'OUT',
      partner_tax_code: '0300000001',
      page: 2,
      pageSize: 50,
    });
    const sql = rowsSql(calls);
    expect(sql).toContain('l.is_counted');
    expect(sql).toMatch(
      /GROUP BY LOWER\(TRIM\(COALESCE\(l\.item_code, ''\)\)\), LOWER\(TRIM\(COALESCE\(l\.description, ''\)\)\), LOWER\(TRIM\(COALESCE\(l\.unit, ''\)\)\)/,
    );
    expect(sql).toMatch(
      /ORDER BY g\.total_amount DESC NULLS LAST, g\.id ASC LIMIT 50 OFFSET 50$/,
    );
    for (const { params } of calls)
      expect(params).toEqual(['OUT', '0300000001']);
  });

  it('tìm kiếm, lọc và khoảng ngày áp cho danh sách, số đếm và tổng', async () => {
    const { service, calls } = setup();
    await service.findAll({
      search: 'lốp',
      date_from: '2026-01-01',
      column_operators: JSON.stringify({
        totalAmount: { operator: 'lt', value: '0' },
        hacked: { operator: 'lt', value: '0' },
      }),
      summary_keys: 'totalAmount,hacked',
    });
    expect(calls).toHaveLength(4);
    for (const { sql, params } of calls) {
      expect(sql).toMatch(/g\.total_amount < \$\d/);
      expect(sql).toMatch(/l\.invoice_date >= \$\d/);
      expect(params).toEqual(expect.arrayContaining(['%lop%', 0]));
    }
  });

  it('đổi số về kiểu number, đơn giá bình quân trống khi số lượng bằng 0', async () => {
    const { service } = setup((sql) =>
      sql.startsWith('SELECT g.*')
        ? [
            {
              id: 'k',
              item_code: 'A1',
              description: 'Lốp',
              unit: null,
              quantity: '0',
              average_unit_price: null,
              pre_vat_amount: '-100.00',
              vat_amount: '-8.00',
              total_amount: '-108.00',
              line_count: '2',
            },
          ]
        : [{ total: '1' }],
    );
    const result = await service.findAll({});
    expect(result.pagination.total).toBe(1);
    expect(result.items[0]).toEqual({
      id: 'k',
      itemCode: 'A1',
      description: 'Lốp',
      unit: undefined,
      quantity: 0,
      averageUnitPrice: undefined,
      preVatAmount: -100,
      vatAmount: -8,
      totalAmount: -108,
      lineCount: 2,
    });
  });

  it('gợi ý cột bỏ bộ lọc của chính cột đó; cột lạ không gọi DB', async () => {
    const { service, calls } = setup();
    await service.findColumnOptions({
      column: 'unit',
      filters: JSON.stringify({ unit: ['Cái'], itemCode: ['A1'] }),
    });
    expect(calls).toHaveLength(2);
    for (const { params } of calls) {
      expect(params).toContain('A1');
      expect(params).not.toContain('Cái');
    }
    calls.length = 0;
    await service.findColumnOptions({ column: 'extra_data' });
    expect(calls).toHaveLength(0);
  });

  it('khoảng ngày ở bộ lọc cột áp lên dòng trước khi gom, kể cả gợi ý cột', async () => {
    const { service, calls } = setup();
    const dateRanges = {
      invoiceDate: { from: '2026-12-01', to: '2026-12-31' },
    };
    await service.findAll({ date_ranges: JSON.stringify(dateRanges) });
    await service.findColumnOptions({
      column: 'unit',
      filters: JSON.stringify({ dateRanges }),
    });
    expect(calls).toHaveLength(4);
    for (const { sql } of calls) {
      expect(sql).toMatch(/l\.invoice_date >= \$\d/);
      expect(sql).toMatch(/l\.invoice_date <= \$\d/);
      expect(sql).not.toMatch(/g\.last_invoice_date [<>]=/);
    }
  });
});
