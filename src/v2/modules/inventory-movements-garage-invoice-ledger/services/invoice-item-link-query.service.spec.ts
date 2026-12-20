import { InvoiceItemLinkQueryService } from './invoice-item-link-query.service';

function build() {
  const query = jest.fn(async (sql: string, _params?: unknown[]) => {
    if (sql.includes('GROUP BY')) {
      return [
        { status: 'PENDING', n: 3 },
        { status: 'POSTED', n: 1 },
      ];
    }
    if (sql.includes('COUNT(*)')) return [{ total: 3 }];
    return [
      {
        id: 'ii1',
        invoiceNo: '0000123',
        status: 'PENDING',
        qty: '2.000',
        unitPrice: '150000.00',
      },
    ];
  });
  return {
    service: new InvoiceItemLinkQueryService({ query } as never),
    query,
  };
}

describe('InvoiceItemLinkQueryService.list', () => {
  it('trả items, pagination và số dòng theo trạng thái; số ở dạng number', async () => {
    const { service } = build();
    const result = await service.list({ status: 'PENDING', page: 1 });
    expect(result.items[0]).toMatchObject({
      id: 'ii1',
      qty: 2,
      unitPrice: 150000,
    });
    expect(result.pagination).toMatchObject({
      page: 1,
      pageSize: 20,
      total: 3,
    });
    expect(result.extraData.statusCounts).toEqual({ PENDING: 3, POSTED: 1 });
  });

  it('mặc định chỉ lấy hóa đơn đã có dòng ghép mã garage và dòng có số lượng', async () => {
    const { service, query } = build();
    await service.list({});
    const sql = query.mock.calls[0][0];
    expect(sql).toContain('COALESCE(ii."quantity", 0) > 0');
    expect(sql).toContain('x."item_code" IS NOT NULL');
  });

  it('scope=all bỏ điều kiện hóa đơn garage', async () => {
    const { service, query } = build();
    await service.list({ scope: 'all' });
    expect(query.mock.calls[0][0]).not.toContain('x."item_code" IS NOT NULL');
  });

  it('bộ lọc đi qua tham số, không nối vào SQL; ký tự đại diện trong từ khóa được thoát', async () => {
    const { service, query } = build();
    await service.list({
      direction: 'OUT',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-31',
      search: "50%'; DROP",
      status: 'SHORT,PENDING',
      page: 2,
      pageSize: 10,
    });
    const [countSql, countParams] = query.mock.calls[0];
    expect(countSql).not.toContain('DROP');
    expect(countParams).toEqual([
      'OUT',
      '2026-12-01',
      '2026-12-31',
      "%50\\%'; DROP%",
      ['SHORT', 'PENDING'],
    ]);
    expect(countSql).toContain('= ANY($5::text[])');
    const [, listParams] = query.mock.calls[1];
    expect(listParams!.slice(-2)).toEqual([10, 10]);
    // Số dòng theo trạng thái không bị lọc theo `status`
    expect(query.mock.calls[2][1]).toHaveLength(4);
  });
});
