import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import type { StockMovementEngineService } from '@/v2/core/flows/inventory-movements';
import {
  moveInvoiceBucket,
  type InvoiceBucketMove,
} from './invoice-bucket-move.helper';

jest.mock(
  '@/v2/modules/warehouses-garage/helpers/garage-warehouse-lookup.helper',
  () => ({ onSiteWarehouseIds: jest.fn().mockResolvedValue(['w1', 'w2']) }),
);

const move = (over: Partial<InvoiceBucketMove> = {}): InvoiceBucketMove => ({
  line: { itemCode: 'PT-1', itemName: 'Lọc dầu', unit: 'Cái', branchId: 'b1' },
  qty: 10,
  from: 1,
  documentType: 'GARAGE_RECEIPT_NO_INVOICE',
  documentId: 'd1',
  transactionDate: new Date('2026-12-25'),
  actor: 'u1',
  action: 'chốt',
  ...over,
});

const setup = (stock: { onHand: number; movedAway: number; used: number }) => {
  const manager = { query: jest.fn().mockResolvedValue([stock]) } as Record<
    string,
    jest.Mock
  >;
  manager.transaction = jest.fn((run: (m: unknown) => unknown) => run(manager));
  const post = jest.fn().mockResolvedValue([
    {
      allocations: [
        { qty: 4, warehouseId: 'w1', unitCost: 50 },
        { qty: 2, warehouseId: 'w2', unitCost: 50 },
      ],
    },
  ]);
  const run = (over?: Partial<InvoiceBucketMove>) =>
    moveInvoiceBucket(
      manager as unknown as EntityManager,
      { post } as unknown as StockMovementEngineService,
      move(over),
    );
  return { post, run };
};

describe('moveInvoiceBucket', () => {
  it('chỉ chuyển phần còn trong kho, giữ kho và giá vốn từng phần', async () => {
    const { post, run } = setup({ onHand: 6, movedAway: 0, used: 4 });
    await expect(run()).resolves.toEqual({ moveQty: 6, issuedQty: 4 });
    expect(post.mock.calls[0][3]).toEqual([
      expect.objectContaining({ direction: 'OUT', invoiceFlag: 1, qty: 6 }),
    ]);
    expect(post.mock.calls[1][3]).toEqual([
      expect.objectContaining({
        direction: 'IN',
        invoiceFlag: 0,
        qty: 4,
        warehouseId: 'w1',
        unitCost: 50,
      }),
      expect.objectContaining({ qty: 2, warehouseId: 'w2', unitCost: 50 }),
    ]);
  });

  it('chiều ngược lại đưa hàng từ ngăn 0 sang ngăn 1', async () => {
    const { post, run } = setup({ onHand: 10, movedAway: 0, used: 0 });
    await run({ from: 0 });
    expect(post.mock.calls[0][3][0].invoiceFlag).toBe(0);
    expect(post.mock.calls[1][3][0].invoiceFlag).toBe(1);
  });

  it('hàng đã xuất hết thì không ghi sổ kho', async () => {
    const { post, run } = setup({ onHand: 0, movedAway: 0, used: 10 });
    await expect(run()).resolves.toEqual({ moveQty: 0, issuedQty: 10 });
    expect(post).not.toHaveBeenCalled();
  });

  it('hàng đã sang chi nhánh khác mà chưa xuất dùng thì từ chối', async () => {
    const { post, run } = setup({ onHand: 6, movedAway: 4, used: 0 });
    await expect(run()).rejects.toThrow(BadRequestException);
    expect(post).not.toHaveBeenCalled();
  });
});
