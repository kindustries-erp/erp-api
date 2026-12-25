import type {
  StockLedgerConfig,
  StockMoveLine,
} from '../contracts/inventory-movements-core.contract';
import type { StockBalanceService } from './stock-balance.service';
import { StockMovementEngineService } from './stock-movement-engine.service';
import type {
  StockWarehouseBalanceService,
  StockWarehouseKey,
} from './stock-warehouse-balance.service';

const doc = {
  branchId: 'b1',
  documentType: 'DOC',
  documentId: 'd1',
  transactionDate: new Date('2026-12-25'),
  createdBy: 'u1',
};
const config: StockLedgerConfig = {
  ledgerScope: 'GARAGE',
  costingMethod: 'WEIGHTED_AVG',
  tables: { balance: {}, transaction: {}, costLayer: {} } as never,
  invoiceBuckets: [0, 1],
  warehouses: {
    balance: {} as never,
    catalog: {} as never,
    receiving: async () => 'main',
    picking: async () => ['shop', 'main'],
    returning: async (_m, _b, id) => (id === 'closed' ? 'main' : id),
  },
};

/** Tồn trong bộ nhớ: `stock` theo `kho|ngăn`, số dư chi nhánh là tổng các kho với giá cho trước. */
function setup(stock: Record<string, number>, price = 100) {
  const wh = new Map(Object.entries(stock));
  const rows = new Map<number, any>();
  for (const flag of [0, 1]) {
    const qty = [...wh].reduce(
      (sum, [key, value]) => sum + (key.endsWith(`|${flag}`) ? value : 0),
      0,
    );
    if (qty > 0)
      rows.set(flag, {
        qtyOnHand: String(qty),
        inventoryValue: String(qty * price),
        avgCost: String(price),
      });
  }
  const tx: any[] = [];
  const lockRow = async (_m: unknown, _t: unknown, key: any) =>
    rows.get(key.invoiceFlag) ?? null;
  const balances = {
    ensureRow: async (_m: unknown, _t: unknown, key: any) => {
      if (!rows.has(key.invoiceFlag))
        rows.set(key.invoiceFlag, {
          qtyOnHand: '0',
          inventoryValue: '0',
          avgCost: '0',
        });
    },
    lockRow,
    lockRowIfExists: lockRow,
  } as unknown as StockBalanceService;
  const keyOf = (k: StockWarehouseKey) => `${k.warehouseId}|${k.invoiceFlag}`;
  const warehouses = {
    lock: async (_m: unknown, _c: unknown, _i: string, ids: string[]) =>
      [...wh]
        .map(([key, qty]) => ({
          warehouseId: key.split('|')[0],
          invoiceFlag: Number(key.split('|')[1]) as 0 | 1,
          qty,
        }))
        .filter((row) => ids.includes(row.warehouseId)),
    add: async (_m: unknown, _c: unknown, k: StockWarehouseKey, q: number) => {
      wh.set(keyOf(k), (wh.get(keyOf(k)) ?? 0) + q);
    },
    take: async (
      _m: unknown,
      _c: unknown,
      k: StockWarehouseKey,
      q: number,
      message: string,
    ) => {
      const left = (wh.get(keyOf(k)) ?? 0) - q;
      if (left < 0) throw new Error(message);
      wh.set(keyOf(k), left);
    },
  } as unknown as StockWarehouseBalanceService;
  const manager = {
    save: async () => undefined,
    getRepository: () => ({
      insert: async (row: any) => void tx.push({ ...row }),
      find: async () => [...tx].reverse(),
    }),
  } as any;
  return {
    engine: new StockMovementEngineService(balances, warehouses),
    manager,
    wh,
    rows,
    tx,
  };
}

const out = (qty: number, extra: Partial<StockMoveLine> = {}) => ({
  itemCode: 'A',
  itemName: 'A',
  unit: 'Cái',
  qty,
  direction: 'OUT' as const,
  transactionType: 'ISSUE' as const,
  ...extra,
});

describe('StockMovementEngineService: tồn theo kho', () => {
  it('nhập không khai kho thì vào kho nhận mặc định, có khai thì vào đúng kho', async () => {
    const s = setup({});
    const line = {
      ...out(4),
      direction: 'IN' as const,
      transactionType: 'RECEIPT' as const,
      unitCost: 100,
    };
    await s.engine.post(s.manager, config, doc, [
      line,
      { ...line, qty: 1, warehouseId: 'defect' },
    ]);
    expect(Object.fromEntries(s.wh)).toEqual({ 'main|0': 4, 'defect|0': 1 });
    expect(s.tx.map((t) => t.warehouseId)).toEqual(['main', 'defect']);
    expect(s.rows.get(0).qtyOnHand).toBe('5');
  });

  it('xuất lấy kho xưởng trước rồi kho chính, trong mỗi kho theo thứ tự ngăn', async () => {
    const s = setup({ 'shop|0': 1, 'shop|1': 1, 'main|0': 5 });
    const [line] = await s.engine.post(s.manager, config, doc, [out(4)]);
    expect(
      line.allocations.map((a) => [a.warehouseId, a.invoiceFlag, a.qty]),
    ).toEqual([
      ['shop', 0, 1],
      ['shop', 1, 1],
      ['main', 0, 2],
    ]);
    expect(Object.fromEntries(s.wh)).toEqual({
      'shop|0': 0,
      'shop|1': 0,
      'main|0': 3,
    });
    expect(line.appliedAmount).toBe(400);
  });

  it('hàng ở kho lỗi không được tính là hàng cấp được, lỗi nêu số còn ở kho khác', async () => {
    const s = setup({ 'main|0': 1, 'defect|0': 9 });
    await expect(
      s.engine.post(s.manager, config, doc, [out(2)]),
    ).rejects.toThrow('kho lấy hàng còn 1, cần 2; còn 9 ở kho khác');
    expect(s.wh.get('main|0')).toBe(1);
    expect(s.tx).toHaveLength(0);
  });

  it('khai kho trên dòng thì chỉ lấy ở kho đó', async () => {
    const s = setup({ 'shop|0': 5, 'defect|0': 2 });
    await s.engine.post(s.manager, config, doc, [
      out(2, { warehouseId: 'defect' }),
    ]);
    expect(s.wh.get('defect|0')).toBe(0);
    expect(s.wh.get('shop|0')).toBe(5);
  });

  it('chuyển kho cùng chi nhánh giữ nguyên số dư và giá trị, ghi hai dòng TRANSFER', async () => {
    const s = setup({ 'main|0': 2, 'main|1': 3 }, 33.33);
    const before = JSON.stringify([...s.rows]);
    const [parts] = await s.engine.moveBetweenWarehouses(
      s.manager,
      config,
      doc,
      [
        {
          itemCode: 'A',
          qty: 4,
          fromWarehouseId: 'main',
          toWarehouseId: 'shop',
        },
      ],
    );
    expect(parts.map((p) => [p.invoiceFlag, p.qty])).toEqual([
      [0, 2],
      [1, 2],
    ]);
    expect(Object.fromEntries(s.wh)).toEqual({
      'main|0': 0,
      'main|1': 1,
      'shop|0': 2,
      'shop|1': 2,
    });
    expect(JSON.stringify([...s.rows])).toBe(before);
    expect(s.tx.map((t) => t.transactionType)).toEqual(
      Array(4).fill('TRANSFER'),
    );
  });

  it('đảo phiếu chuyển kho trả hàng về kho gửi, không đụng số dư chi nhánh', async () => {
    const s = setup({ 'main|0': 3 });
    const line = {
      itemCode: 'A',
      qty: 3,
      fromWarehouseId: 'main',
      toWarehouseId: 'shop',
    };
    await s.engine.moveBetweenWarehouses(s.manager, config, doc, [line]);
    const before = JSON.stringify([...s.rows]);
    await s.engine.reverse(s.manager, config, doc);
    expect(Object.fromEntries(s.wh)).toEqual({ 'main|0': 3, 'shop|0': 0 });
    expect(JSON.stringify([...s.rows])).toBe(before);
    expect(
      s.tx.filter((t) => t.transactionType === 'TRANSFER_CANCEL'),
    ).toHaveLength(2);
  });

  it('đảo phiếu xuất khi kho gốc đã đóng: hàng và dòng đảo về kho mặc định', async () => {
    const s = setup({ 'closed|0': 2 });
    await s.engine.post(s.manager, config, doc, [
      out(2, { warehouseId: 'closed' }),
    ]);
    await s.engine.reverse(s.manager, config, doc);
    expect(Object.fromEntries(s.wh)).toEqual({ 'closed|0': 0, 'main|0': 2 });
    expect(s.tx.at(-1)).toMatchObject({
      transactionType: 'ISSUE_CANCEL',
      warehouseId: 'main',
    });
  });

  it('không đảo được phiếu nhập khi hàng đã rời kho đã nhận', async () => {
    const s = setup({});
    await s.engine.post(s.manager, config, doc, [
      {
        ...out(2),
        direction: 'IN',
        transactionType: 'RECEIPT',
        unitCost: 100,
      },
    ]);
    s.wh.set('main|0', 0);
    s.wh.set('shop|0', 2);
    await expect(s.engine.reverse(s.manager, config, doc)).rejects.toThrow(
      'kho đã nhận không còn đủ 2 A',
    );
  });
});
