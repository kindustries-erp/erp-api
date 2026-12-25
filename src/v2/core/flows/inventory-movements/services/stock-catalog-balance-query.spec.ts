import { StockCatalogBalanceQuery } from './stock-catalog-balance-query';
import { StockLedgerQueryService } from './stock-ledger-query.service';

/** Query builder giả cho alias i (danh mục); mỗi lần createQueryBuilder trả một bản mới. */
function fakeQb(result: { rows?: unknown[]; raw?: unknown; count?: number }) {
  const qb: Record<string, any> = {};
  for (const m of [
    'where',
    'andWhere',
    'leftJoin',
    'select',
    'addSelect',
    'orderBy',
    'addOrderBy',
    'offset',
    'limit',
  ]) {
    qb[m] = jest.fn(() => qb);
  }
  qb.getRawMany = jest.fn(async () => result.rows ?? []);
  qb.getRawOne = jest.fn(async () => result.raw);
  qb.getCount = jest.fn(async () => result.count ?? 0);
  return qb;
}

function setup(qbs: Record<string, any>[]) {
  const createQueryBuilder = jest.fn(() => qbs.shift());
  const dataSource = {
    getRepository: jest.fn(() => ({ createQueryBuilder })),
    getMetadata: jest.fn(() => ({ tableName: 'garage_stock_balances' })),
  };
  const config = {
    ledgerScope: 'GARAGE',
    costingMethod: 'WEIGHTED_AVG' as const,
    tables: { balance: 'B', transaction: 'T', costLayer: 'C' } as never,
    itemCatalog: { entity: 'ITEMS' as never, groupField: 'itemGroup' },
  };
  return { dataSource, config };
}

describe('StockCatalogBalanceQuery', () => {
  it('chỉ lấy mã đang dùng của danh mục, nối số dư gộp theo mã và lọc tab theo tồn COALESCE', () => {
    const qb = fakeQb({});
    const { dataSource, config } = setup([qb]);
    const query = new StockCatalogBalanceQuery(
      dataSource as never,
      config,
      config.itemCatalog,
      () => '(movements)',
    );
    query.base('a_b', 'OUT_OF_STOCK');
    expect(dataSource.getRepository).toHaveBeenCalledWith('ITEMS');
    expect(qb.where).toHaveBeenCalledWith('i.isDeleted = false');
    expect(qb.andWhere).toHaveBeenCalledWith('i.isActive = true');
    expect(qb.andWhere).toHaveBeenCalledWith('COALESCE(s.qty_on_hand, 0) = 0');
    expect(qb.andWhere).toHaveBeenCalledWith(
      '(i.itemCode ILIKE :q OR i.itemName ILIKE :q)',
      { q: '%a\\_b%' },
    );
    const [balanceSql, alias] = qb.leftJoin.mock.calls[0];
    expect(alias).toBe('s');
    expect(balanceSql).toContain('FROM garage_stock_balances b');
    expect(balanceSql).toContain("b.ledger_scope = 'GARAGE'");
    expect(balanceSql).toContain('GROUP BY b.item_code');
    expect(qb.leftJoin).toHaveBeenCalledWith(
      '(movements)',
      'm',
      'm.item_code = i.itemCode',
    );
    expect(query.columns.itemGroup).toEqual({
      sql: 'i.itemGroup',
      type: 'text',
    });
  });

  it('trả dòng theo danh mục: mã chưa có phiếu tồn 0, kèm loại và nhóm hàng, summaries và số đếm tab', async () => {
    const list = fakeQb({
      rows: [
        {
          id: 'i1',
          itemCode: 'VT-01',
          itemName: 'Lọc gió',
          unit: 'Cái',
          itemType: 'VT',
          itemGroup: 'VT-PT',
          qtyOnHand: '3.000',
          avgCost: '10.00',
          inventoryValue: '30.00',
          qtyReceived: '5',
          qtyIssued: '2',
          qtyAdjusted: '0',
          updatedAt: null,
        },
        {
          id: 'i2',
          itemCode: 'VT-02',
          itemName: 'Dầu',
          unit: null,
          itemType: 'VT',
          itemGroup: null,
          qtyOnHand: '0',
          avgCost: '0',
          inventoryValue: '0',
          qtyReceived: '0',
          qtyIssued: '0',
          qtyAdjusted: '0',
          updatedAt: null,
        },
      ],
    });
    const count = fakeQb({ count: 2 });
    const sums = fakeQb({
      raw: {
        qtyOnHand: '3',
        inventoryValue: '30',
        qtyReceived: '5',
        qtyIssued: '2',
        qtyAdjusted: '0',
      },
    });
    const tabs = [2, 1, 1, 0].map((c) => fakeQb({ count: c }));
    const { dataSource, config } = setup([list, count, sums, ...tabs]);
    const svc = new StockLedgerQueryService(dataSource as never, config);

    const out = await svc.listBalances({ sort: '-qtyOnHand,bad', page: 1 });

    expect(list.orderBy).toHaveBeenCalledWith(
      'COALESCE(s.qty_on_hand, 0)',
      'DESC',
    );
    expect(list.addOrderBy).toHaveBeenCalledWith('i.id', 'ASC');
    expect(out.items).toHaveLength(2);
    expect(out.items[0]).toMatchObject({
      id: 'i1',
      itemCode: 'VT-01',
      itemType: 'VT',
      itemGroup: 'VT-PT',
      qtyOnHand: 3,
      qtyReceived: 5,
      qtyIssued: 2,
    });
    expect(out.items[1]).toMatchObject({
      itemCode: 'VT-02',
      unit: '',
      itemGroup: null,
      qtyOnHand: 0,
      inventoryValue: 0,
    });
    expect(out.pagination.total).toBe(2);
    expect(out.summaries.qtyOnHand).toEqual({
      total: 3,
      pageSubtotal: 3,
      cumulative: 3,
    });
    expect(out.summaries.qtyReceived.total).toBe(5);
    expect(out.extraData.tabCounts).toEqual({
      ALL: 2,
      IN_STOCK: 1,
      OUT_OF_STOCK: 1,
      NEGATIVE: 0,
    });
  });

  it('getBalanceStats: một truy vấn trên cùng nguồn dòng, không lọc, đổi chuỗi sang số', async () => {
    const qb = fakeQb({
      raw: {
        ALL: '6',
        IN_STOCK: '3',
        OUT_OF_STOCK: '2',
        NEGATIVE: '1',
        qtyOnHand: '95.500',
        inventoryValue: '500.00',
      },
    });
    const { dataSource, config } = setup([qb]);
    const svc = new StockLedgerQueryService(dataSource as never, config);

    expect(await svc.getBalanceStats()).toEqual({
      total: 6,
      groups: {
        stockState: { ALL: 6, IN_STOCK: 3, OUT_OF_STOCK: 2, NEGATIVE: 1 },
      },
      metrics: { qtyOnHand: 95.5, inventoryValue: 500 },
    });
    expect(qb.where).toHaveBeenCalledWith('i.isDeleted = false');
    expect(qb.andWhere.mock.calls).toEqual([['i.isActive = true']]);
    expect(qb.addSelect).toHaveBeenCalledWith(
      'COUNT(*) FILTER (WHERE COALESCE(s.qty_on_hand, 0) < 0)',
      'NEGATIVE',
    );
  });

  it('getBalanceStats: bảng tồn rỗng trả 0', async () => {
    const { dataSource, config } = setup([fakeQb({})]);
    const svc = new StockLedgerQueryService(dataSource as never, config);
    expect(await svc.getBalanceStats()).toEqual({
      total: 0,
      groups: {
        stockState: { ALL: 0, IN_STOCK: 0, OUT_OF_STOCK: 0, NEGATIVE: 0 },
      },
      metrics: { qtyOnHand: 0, inventoryValue: 0 },
    });
  });

  it('lọc một kho: số lượng theo kho, nhập xuất tính riêng kho đó; sổ không theo dõi kho thì báo lỗi', () => {
    const qb = fakeQb({});
    qb.setParameter = jest.fn(() => qb);
    const { dataSource, config } = setup([qb, fakeQb({})]);
    const movements = jest.fn(() => '(movements)');
    const withWarehouses = {
      ...config,
      warehouses: { balance: 'WB', catalog: 'W' } as never,
    };
    new StockCatalogBalanceQuery(
      dataSource as never,
      withWarehouses,
      config.itemCatalog,
      movements,
    ).base(undefined, undefined, undefined, undefined, 'w1');
    expect(movements).toHaveBeenCalledWith(true);
    expect(qb.leftJoin.mock.calls[0][0]).toContain(
      'q.warehouse_id = :warehouseId',
    );
    expect(qb.setParameter).toHaveBeenCalledWith('warehouseId', 'w1');

    expect(() =>
      new StockCatalogBalanceQuery(
        dataSource as never,
        config,
        config.itemCatalog,
        movements,
      ).base(undefined, undefined, undefined, undefined, 'w1'),
    ).toThrow('không theo dõi tồn theo kho');
  });
});
