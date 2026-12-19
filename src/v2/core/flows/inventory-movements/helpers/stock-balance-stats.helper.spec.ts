import { loadStockBalanceStats } from './stock-balance-stats.helper';

function fakeQb(raw?: Record<string, string>) {
  const qb: Record<string, jest.Mock> = {};
  qb.select = jest.fn(() => qb);
  qb.addSelect = jest.fn(() => qb);
  qb.getRawOne = jest.fn(async () => raw);
  return qb;
}

describe('loadStockBalanceStats', () => {
  it('đếm từng tab và cộng tổng theo đúng biểu thức cột của bảng nguồn', async () => {
    const qb = fakeQb({
      ALL: '4',
      IN_STOCK: '2',
      OUT_OF_STOCK: '1',
      NEGATIVE: '1',
      qtyOnHand: '7.500',
      inventoryValue: '-20.00',
    });

    const out = await loadStockBalanceStats(
      qb as never,
      'b.qtyOnHand',
      'b.inventoryValue',
    );

    expect(out).toEqual({
      total: 4,
      groups: {
        stockState: { ALL: 4, IN_STOCK: 2, OUT_OF_STOCK: 1, NEGATIVE: 1 },
      },
      metrics: { qtyOnHand: 7.5, inventoryValue: -20 },
    });
    expect(qb.select).toHaveBeenCalledWith('COUNT(*)', 'ALL');
    expect(qb.addSelect.mock.calls).toEqual([
      ['COUNT(*) FILTER (WHERE b.qtyOnHand > 0)', 'IN_STOCK'],
      ['COUNT(*) FILTER (WHERE b.qtyOnHand = 0)', 'OUT_OF_STOCK'],
      ['COUNT(*) FILTER (WHERE b.qtyOnHand < 0)', 'NEGATIVE'],
      ['COALESCE(SUM(b.qtyOnHand), 0)', 'qtyOnHand'],
      ['COALESCE(SUM(b.inventoryValue), 0)', 'inventoryValue'],
    ]);
    expect(qb.getRawOne).toHaveBeenCalledTimes(1);
  });

  it('không có dòng nào thì trả 0', async () => {
    const out = await loadStockBalanceStats(fakeQb() as never, 'q', 'v');
    expect(out.total).toBe(0);
    expect(out.metrics).toEqual({ qtyOnHand: 0, inventoryValue: 0 });
  });
});
