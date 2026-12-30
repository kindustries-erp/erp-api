import { DataSource } from 'typeorm';

import { InvoiceLinesQueryService } from './invoice-lines-query.service';

/** Chạy query builder thật của TypeORM, chỉ chặn lệnh gửi xuống DB để đọc SQL và tham số. */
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
  return { service: new InvoiceLinesQueryService(dataSource), calls };
}

const listSql = (calls: { sql: string }[]) =>
  calls.find(({ sql }) => sql.startsWith('SELECT l.*'))!.sql;

describe('InvoiceLinesQueryService', () => {
  it('giới hạn theo chiều và MST ở nguồn, sắp xếp ổn định, phân trang', async () => {
    const { service, calls } = setup();
    await service.findAll({
      direction: 'OUT',
      partner_tax_code: ' 0300000001 ',
      page: 3,
      pageSize: 50,
    });
    for (const { params } of calls) {
      expect(params).toEqual(['OUT', '0300000001']);
    }
    expect(listSql(calls)).toMatch(
      /ORDER BY l\.invoice_date DESC NULLS LAST, l\.invoice_id ASC, l\.line_no ASC NULLS LAST, l\.id ASC LIMIT 50 OFFSET 100$/,
    );
  });

  it('khóa chi nhánh thì chỉ lấy dòng của hóa đơn thuộc chi nhánh đó', async () => {
    const { service, calls } = setup();
    await service.findAll({ direction: 'OUT' }, 'b-dt');
    await service.findColumnOptions({ column: 'unit' }, 'b-dt');
    expect(calls.length).toBeGreaterThan(1);
    for (const { sql, params } of calls) {
      expect(sql).toContain('= ANY(bi.branch_ids)');
      expect(params).toContain('b-dt');
    }
  });

  it('tìm kiếm và lọc áp dụng cho cả danh sách, số đếm và tổng', async () => {
    const { service, calls } = setup();
    await service.findAll({
      search: 'lốp',
      column_operators: JSON.stringify({
        preVatAmount: { operator: 'lt', value: '0' },
        hacked: { operator: 'lt', value: '0' },
      }),
      summary_keys: 'preVatAmount,hacked',
    });
    expect(calls).toHaveLength(4);
    for (const { sql, params } of calls) {
      expect(sql).toMatch(/l\.pre_vat_amount < \$\d/);
      expect(params).toEqual(expect.arrayContaining(['%lop%', 0]));
    }
  });

  it('trả tổng số dòng, phần đã loại và số hóa đơn lệch', async () => {
    const { service } = setup((sql) =>
      sql.includes('AS "unmatched"')
        ? [
            {
              total: '41',
              lines: '3',
              invoices: '1',
              amount: '-500.00',
              unmatched: '2',
            },
          ]
        : [],
    );
    await expect(service.findAll({ pageSize: 20 })).resolves.toMatchObject({
      items: [],
      pagination: { total: 41, totalPages: 3 },
      extraData: {
        excludedLines: { count: 3, invoiceCount: 1, totalAmount: -500 },
        unmatchedInvoices: 2,
      },
    });
  });

  it('gợi ý cột bỏ bộ lọc của chính cột đó; cột lạ trả rỗng, không gọi DB', async () => {
    const { service, calls } = setup();
    await service.findColumnOptions({
      column: 'unit',
      partner_tax_code: '0300000001',
      filters: JSON.stringify({ unit: ['Cái'], itemCode: ['A1'] }),
    });
    expect(calls).toHaveLength(2);
    for (const { params } of calls) {
      expect(params).toContain('A1');
      expect(params).not.toContain('Cái');
    }
    calls.length = 0;
    await expect(
      service.findColumnOptions({ column: 'extra_data' }),
    ).resolves.toMatchObject({ items: [] });
    expect(calls).toHaveLength(0);
  });

  it('lọc đối tác, trạng thái, loại dòng và chi nhánh cho mọi câu và gợi ý cột', async () => {
    const { service, calls } = setup();
    const branch = '11111111-1111-4111-8111-111111111111';
    const filters = JSON.stringify({
      partner: ['Cty A'],
      taxInvoiceStatus: ['4'],
      lineGroup: ['DISCOUNT'],
      branchIds: [branch, "x' OR 1=1"],
    });
    await service.findAll({
      column_filters: filters,
      summary_keys: 'totalAmount',
    });
    await service.findColumnOptions({ column: 'unit', filters });
    expect(calls).toHaveLength(6);
    for (const { sql, params } of calls) {
      expect(sql).toContain('l.branch_ids && ARRAY[');
      expect(params).toEqual(
        expect.arrayContaining(['Cty A', 'DISCOUNT', branch]),
      );
      expect(params).not.toContain("x' OR 1=1");
    }
  });

  it('nạp tên chi nhánh một lần cho cả trang', async () => {
    const { service, calls } = setup((sql) =>
      sql.includes('branches_management')
        ? [{ id: 'b1', code: 'PQ', name: 'Phổ Quang' }]
        : sql.startsWith('SELECT l.*')
          ? [
              { id: '1', branch_ids: ['b1'] },
              { id: '2', branch_ids: ['b1'] },
            ]
          : [],
    );
    const { items } = await service.findAll({});
    expect(items.map((i) => i.branches[0]?.name)).toEqual([
      'Phổ Quang',
      'Phổ Quang',
    ]);
    expect(
      calls.filter(({ sql }) => sql.includes('branches_management')),
    ).toHaveLength(1);
  });
});
