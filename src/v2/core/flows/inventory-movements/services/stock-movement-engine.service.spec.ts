import { BadRequestException, ConflictException } from '@nestjs/common';
import { StockBalanceService } from './stock-balance.service';
import { StockWarehouseBalanceService } from './stock-warehouse-balance.service';
import {
  StockMovementEngineService,
  StockDocumentContext,
} from './stock-movement-engine.service';
import type {
  StockLedgerConfig,
  StockMoveLine,
} from '../contracts/inventory-movements-core.contract';

const tables = { balance: {}, transaction: {}, costLayer: {} } as never;
const config: StockLedgerConfig = {
  ledgerScope: 'GARAGE',
  costingMethod: 'WEIGHTED_AVG',
  tables,
};
const doc: StockDocumentContext = {
  branchId: null,
  documentType: 'GARAGE_STOCK_RECEIPT',
  documentId: 'doc-1',
  transactionDate: new Date('2026-11-06'),
  createdBy: 'u1',
};

/** Giả lập số dư theo mã hàng và sổ giao dịch trong bộ nhớ. Khóa `MÃ` là ngăn 0, `MÃ#1` là ngăn 1. */
function setup(
  initial: Record<string, { qty: number; value: number }> = {},
  originals: unknown[] = [],
) {
  const balances: Record<string, any> = {};
  const keyOf = (key: { itemCode: string; invoiceFlag?: number }) =>
    key.invoiceFlag ? `${key.itemCode}#1` : key.itemCode;
  const row = (code: string, qty: number, value: number) => ({
    ledgerScope: 'GARAGE',
    branchId: null,
    itemCode: code.split('#')[0],
    invoiceFlag: code.endsWith('#1') ? 1 : 0,
    qtyOnHand: String(qty),
    inventoryValue: String(value),
    avgCost: String(qty ? value / qty : 0),
  });
  for (const [code, v] of Object.entries(initial)) {
    balances[code] = row(code, v.qty, v.value);
  }
  const txInserts: any[] = [];
  const lock = jest.fn(
    async (_m: unknown, _t: unknown, key: { itemCode: string }) =>
      balances[keyOf(key)] ?? null,
  );
  const balanceService = {
    ensureRow: jest.fn(
      async (_m: unknown, _t: unknown, key: { itemCode: string }) => {
        balances[keyOf(key)] ??= row(keyOf(key), 0, 0);
      },
    ),
    lockRow: lock,
    lockRowIfExists: lock,
  } as unknown as StockBalanceService;
  const txRepo = {
    insert: jest.fn(async (entry: any) => {
      txInserts.push(entry);
    }),
    find: jest.fn(async () => originals),
  };
  const manager = {
    getRepository: jest.fn(() => txRepo),
    save: jest.fn(async (_t: unknown, entry: unknown) => entry),
  } as any;
  return {
    engine: new StockMovementEngineService(
      balanceService,
      new StockWarehouseBalanceService(),
    ),
    manager,
    balances,
    txInserts,
  };
}

describe('StockMovementEngineService.post', () => {
  it('nhập ghi tồn và sổ giao dịch RECEIPT', async () => {
    const { engine, manager, balances, txInserts } = setup();
    const lines: StockMoveLine[] = [
      {
        itemCode: 'P1',
        itemName: 'Lọc dầu',
        unit: 'Cái',
        qty: 10,
        direction: 'IN',
        transactionType: 'RECEIPT',
        unitCost: 100,
      },
    ];
    const posted = await engine.post(manager, config, doc, lines);
    expect(posted[0].appliedUnitCost).toBe(100);
    expect(Number(balances.P1.qtyOnHand)).toBe(10);
    expect(txInserts[0]).toMatchObject({
      transactionType: 'RECEIPT',
      qtyIn: '10',
      qtyOut: '0',
      documentId: 'doc-1',
    });
  });

  it('xuất dùng giá vốn bình quân và ghi ISSUE', async () => {
    const { engine, manager, balances, txInserts } = setup({
      P1: { qty: 10, value: 1000 },
    });
    const posted = await engine.post(manager, config, doc, [
      {
        itemCode: 'P1',
        itemName: 'Lọc dầu',
        unit: 'Cái',
        qty: 4,
        direction: 'OUT',
        transactionType: 'ISSUE',
      },
    ]);
    expect(posted[0].appliedUnitCost).toBe(100);
    expect(Number(balances.P1.qtyOnHand)).toBe(6);
    expect(txInserts[0]).toMatchObject({
      transactionType: 'ISSUE',
      qtyOut: '4',
      unitCost: '100',
    });
  });

  it('xuất vượt tồn bị chặn, không cắt về 0', async () => {
    const { engine, manager, balances } = setup({ P1: { qty: 3, value: 300 } });
    await expect(
      engine.post(manager, config, doc, [
        {
          itemCode: 'P1',
          itemName: 'x',
          unit: 'Cái',
          qty: 5,
          direction: 'OUT',
          transactionType: 'ISSUE',
        },
      ]),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(Number(balances.P1.qtyOnHand)).toBe(3);
  });

  it('từ chối số lượng không dương và nhập thiếu giá', async () => {
    const { engine, manager } = setup();
    await expect(
      engine.post(manager, config, doc, [
        {
          itemCode: 'P1',
          itemName: 'x',
          unit: 'Cái',
          qty: 0,
          direction: 'IN',
          transactionType: 'RECEIPT',
          unitCost: 1,
        },
      ]),
    ).rejects.toThrow(BadRequestException);
    await expect(
      engine.post(manager, config, doc, [
        {
          itemCode: 'P1',
          itemName: 'x',
          unit: 'Cái',
          qty: 1,
          direction: 'IN',
          transactionType: 'RECEIPT',
        },
      ]),
    ).rejects.toThrow(BadRequestException);
  });
});

describe('StockMovementEngineService.reverse', () => {
  it('đảo phiếu nhập: trừ đúng số lượng và ghi RECEIPT_CANCEL', async () => {
    const originals = [
      {
        ledgerScope: 'GARAGE',
        branchId: null,
        itemCode: 'P1',
        transactionType: 'RECEIPT',
        qtyIn: '10',
        qtyOut: '0',
        unitCost: '100',
        createdAt: new Date(),
      },
    ];
    const { engine, manager, balances, txInserts } = setup(
      { P1: { qty: 10, value: 1000 } },
      originals,
    );
    await engine.reverse(manager, config, doc);
    expect(Number(balances.P1.qtyOnHand)).toBe(0);
    expect(txInserts[0]).toMatchObject({
      transactionType: 'RECEIPT_CANCEL',
      qtyOut: '10',
    });
  });

  it('không đảo phiếu nhập khi tồn đã bị xuất hết', async () => {
    const originals = [
      {
        ledgerScope: 'GARAGE',
        branchId: null,
        itemCode: 'P1',
        transactionType: 'RECEIPT',
        qtyIn: '10',
        qtyOut: '0',
        unitCost: '100',
        createdAt: new Date(),
      },
    ];
    const { engine, manager, balances } = setup(
      { P1: { qty: 4, value: 400 } },
      originals,
    );
    await expect(engine.reverse(manager, config, doc)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(Number(balances.P1.qtyOnHand)).toBe(4);
  });

  it('không đảo lần thứ hai', async () => {
    const originals = [
      {
        ledgerScope: 'GARAGE',
        branchId: null,
        itemCode: 'P1',
        transactionType: 'RECEIPT_CANCEL',
        qtyIn: '0',
        qtyOut: '10',
        unitCost: '100',
        createdAt: new Date(),
      },
    ];
    const { engine, manager } = setup({ P1: { qty: 0, value: 0 } }, originals);
    await expect(engine.reverse(manager, config, doc)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});

describe('StockMovementEngineService: ngăn có/không hóa đơn', () => {
  const two: StockLedgerConfig = { ...config, invoiceBuckets: [0, 1] };
  const move = (extra: Partial<StockMoveLine>): StockMoveLine => ({
    itemCode: 'P1',
    itemName: 'Lọc dầu',
    unit: 'Cái',
    qty: 1,
    direction: 'OUT',
    transactionType: 'ISSUE',
    ...extra,
  });

  it('nhập vào đúng ngăn khai báo, không đụng ngăn kia', async () => {
    const { engine, manager, balances, txInserts } = setup({
      P1: { qty: 2, value: 200 },
    });
    await engine.post(manager, two, doc, [
      move({ direction: 'IN', qty: 3, unitCost: 150, invoiceFlag: 1 }),
    ]);
    expect(Number(balances['P1#1'].qtyOnHand)).toBe(3);
    expect(Number(balances.P1.qtyOnHand)).toBe(2);
    expect(txInserts[0].invoiceFlag).toBe(1);
  });

  it('xuất hết ngăn không hóa đơn rồi mới lấy ngăn có hóa đơn, mỗi ngăn giá riêng', async () => {
    const { engine, manager, balances, txInserts } = setup({
      P1: { qty: 2, value: 200 },
      'P1#1': { qty: 5, value: 750 },
    });
    const [posted] = await engine.post(manager, two, doc, [move({ qty: 3 })]);
    expect(posted.allocations).toEqual([
      { invoiceFlag: 0, qty: 2, unitCost: 100 },
      { invoiceFlag: 1, qty: 1, unitCost: 150 },
    ]);
    expect(posted.appliedAmount).toBe(350);
    expect(posted.appliedUnitCost).toBe(116.67);
    expect(Number(balances.P1.qtyOnHand)).toBe(0);
    expect(Number(balances['P1#1'].qtyOnHand)).toBe(4);
    expect(txInserts.map((t) => [t.invoiceFlag, t.qtyOut])).toEqual([
      [0, '2'],
      [1, '1'],
    ]);
  });

  it('dòng khai bucketOrder [1, 0] thì lấy ngăn có hóa đơn trước, thiếu mới sang ngăn kia', async () => {
    const { engine, manager, balances } = setup({
      P1: { qty: 2, value: 200 },
      'P1#1': { qty: 2, value: 300 },
    });
    const [posted] = await engine.post(manager, two, doc, [
      move({ qty: 3, bucketOrder: [1, 0] }),
    ]);
    expect(posted.allocations).toEqual([
      { invoiceFlag: 1, qty: 2, unitCost: 150 },
      { invoiceFlag: 0, qty: 1, unitCost: 100 },
    ]);
    expect(Number(balances.P1.qtyOnHand)).toBe(1);
    expect(Number(balances['P1#1'].qtyOnHand)).toBe(0);
  });

  it('thiếu tồn tính trên tổng hai ngăn và không trừ ngăn nào', async () => {
    const { engine, manager, balances, txInserts } = setup({
      P1: { qty: 2, value: 200 },
      'P1#1': { qty: 1, value: 150 },
    });
    await expect(
      engine.post(manager, two, doc, [move({ qty: 4 })]),
    ).rejects.toThrow('còn 3, cần 4');
    expect(Number(balances.P1.qtyOnHand)).toBe(2);
    expect(txInserts).toHaveLength(0);
  });

  it('sổ một ngăn 1 (kho hóa đơn) chỉ dùng ngăn 1', async () => {
    const { engine, manager, balances, txInserts } = setup({
      'P1#1': { qty: 2, value: 200 },
    });
    await engine.post(manager, { ...config, invoiceBuckets: [1] }, doc, [
      move({ qty: 1 }),
      move({ direction: 'IN', qty: 1, unitCost: 100 }),
    ]);
    expect(Number(balances['P1#1'].qtyOnHand)).toBe(2);
    expect(txInserts.every((t) => t.invoiceFlag === 1)).toBe(true);
  });

  it('đảo phiếu xuất trả hàng về đúng ngăn đã lấy', async () => {
    const original = (
      invoiceFlag: number,
      qtyOut: string,
      unitCost: string,
    ) => ({
      ledgerScope: 'GARAGE',
      branchId: null,
      itemCode: 'P1',
      invoiceFlag,
      transactionType: 'ISSUE',
      qtyIn: '0',
      qtyOut,
      unitCost,
      createdAt: new Date(),
    });
    const { engine, manager, balances } = setup(
      { P1: { qty: 0, value: 0 }, 'P1#1': { qty: 4, value: 600 } },
      [original(0, '2', '100'), original(1, '1', '150')],
    );
    await engine.reverse(manager, two, doc);
    expect(Number(balances.P1.inventoryValue)).toBe(200);
    expect(Number(balances['P1#1'].inventoryValue)).toBe(750);
  });
});
