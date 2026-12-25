import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';

import { type FlowCommandMeta, internalFlowMeta } from '@/v2/core/flows/base';
import { BaseVoucherEngineService } from '@/v2/core/data/goods-receipts/services/base-voucher-engine.service';
import { GarageGoodsReceipt } from '@/v2/modules/goods-receipts-garage/entities/garage-goods-receipt.entity';
import { GarageGoodsReceiptLine } from '@/v2/modules/goods-receipts-garage/entities/garage-goods-receipt-line.entity';
import { GarageProcurementOrder } from '@/v2/modules/procurement-orders-garage/entities/procurement-order.entity';
import { GarageProcurementOrderLine } from '@/v2/modules/procurement-orders-garage/entities/procurement-order-line.entity';
import { GarageProcurementProcessService } from './garage-procurement-process.service';

const ORDER_LINE_1 = '11111111-1111-4111-8111-111111111111';

function makeOrder(over: Partial<GarageProcurementOrder> = {}) {
  return Object.assign(new GarageProcurementOrder(), {
    id: 'o1',
    orderNo: 'PO-1',
    branchId: 'b1',
    supplierId: 's1',
    isDeleted: false,
    ...over,
  });
}

function makeLines(): GarageGoodsReceiptLine[] {
  return [
    Object.assign(new GarageGoodsReceiptLine(), {
      id: 'rl1',
      lineNo: 1,
      itemCode: 'P1',
      itemName: 'Phụ tùng',
      unit: 'Cái',
      qtyReceived: '2',
      unitCost: '10',
      procurementOrderLineId: ORDER_LINE_1,
    }),
  ];
}

function makeReceipt(over: Partial<GarageGoodsReceipt> = {}) {
  return Object.assign(new GarageGoodsReceipt(), {
    id: 'r1',
    status: 'DRAFT',
    branchId: 'b1',
    supplierId: 's1',
    garageProcurementOrderId: 'o1',
    receiptDate: '2026-11-11',
    createdBy: 'u1',
    ...over,
  });
}

/** Lệnh nội bộ; response là trạng thái và mã phiếu. */
const command = (over: Partial<FlowCommandMeta> = {}) => ({
  meta: { ...internalFlowMeta('actor'), ...over },
  present: (_m: unknown, r: GarageGoodsReceipt) =>
    Promise.resolve({ id: r.id, status: r.status }),
});

const ORDER_LINES = [
  { id: ORDER_LINE_1, itemCode: 'P1', qtyOrdered: '5', qtyFulfilled: '1' },
  { id: 'ol2', itemName: 'Dầu', qtyOrdered: '3', qtyFulfilled: '0' },
];
const balance = (used: number, adding: number) => ({
  ref: {
    type: 'PROCUREMENT_ORDER_LINE_GARAGE',
    id: ORDER_LINE_1,
    code: 'PO-1 - P1',
  },
  total: 5,
  used,
  adding,
  remaining: 5 - used - adding,
});

/** Kho khóa trong bộ nhớ. */
function memoryStore() {
  const saved = new Map<string, unknown>();
  return {
    claim: (_m: unknown, c: { key: string }) =>
      Promise.resolve(saved.get(c.key) ?? null),
    save: (_m: unknown, c: { key: string }, result: unknown) => {
      saved.set(c.key, result);
      return Promise.resolve();
    },
  };
}

function setup(
  opts: {
    receipt?: GarageGoodsReceipt;
    order?: GarageProcurementOrder | null;
    lines?: GarageGoodsReceiptLine[];
    /** Số giao dịch xuất/điều chỉnh sau phiếu trong sổ (0 = hàng chưa dùng). */
    usedAfter?: number;
  } = {},
) {
  const receipt = opts.receipt ?? makeReceipt();
  const order = opts.order === undefined ? makeOrder() : opts.order;
  const manager = {
    findOne: jest.fn(async (entity: unknown) =>
      entity === GarageProcurementOrder ? order : receipt,
    ),
    find: jest.fn((entity: unknown) =>
      Promise.resolve(
        entity === GarageProcurementOrderLine
          ? ORDER_LINES
          : (opts.lines ?? makeLines()),
      ),
    ),
    save: jest.fn(async (_t: unknown, v: unknown) => v),
    // Danh mục có nhà cung cấp `s1`; không có hóa đơn nào đang bù phiếu nhập
    query: jest.fn(async (sql: string, params?: [string[]]) =>
      sql.includes('FROM business_partners_management')
        ? (params?.[0] ?? [])
            .filter((id) => id === 's1')
            .map((id) => ({ id, name: 'NCC 1' }))
        : [],
    ),
    getRepository: jest.fn(() => {
      const qb: Record<string, jest.Mock> = {};
      for (const m of ['select', 'where', 'andWhere']) {
        qb[m] = jest.fn(() => qb);
      }
      qb.getRawOne = jest.fn().mockResolvedValue({ at: new Date() });
      qb.getCount = jest.fn().mockResolvedValue(opts.usedAfter ?? 0);
      return { createQueryBuilder: jest.fn(() => qb) };
    }),
  };
  const dataSource = {
    transaction: (cb: (m: unknown) => Promise<unknown>) => cb(manager),
  };
  const publish = jest.fn().mockResolvedValue(undefined);
  const fulfilment = {
    applyGoodsReceipt: jest.fn().mockResolvedValue(undefined),
    revertGoodsReceipt: jest.fn().mockResolvedValue(undefined),
  };
  const itemResolver = {
    resolveLines: jest.fn((_m: unknown, lines: unknown) =>
      Promise.resolve(lines),
    ),
  };
  const stock = {
    post: jest.fn().mockResolvedValue(undefined),
    reverse: jest.fn().mockResolvedValue(undefined),
  };
  const svc = new GarageProcurementProcessService(
    dataSource as never,
    { publish } as never,
    memoryStore() as never,
    fulfilment as never,
    stock as never,
    new BaseVoucherEngineService(),
    itemResolver as never,
  );
  return { svc, receipt, manager, publish, fulfilment, stock, itemResolver };
}

describe('GarageProcurementProcessService.postReceipt', () => {
  it('đơn chỉ gõ tên nhà cung cấp: chưa chọn trong danh mục thì không nhập kho', async () => {
    const { svc, stock, fulfilment } = setup({
      order: makeOrder({ supplierId: null, supplierName: 'Minh A' }),
      receipt: makeReceipt({ supplierId: null, supplierName: 'Minh A' }),
    });
    await expect(svc.postReceipt('r1', command())).rejects.toMatchObject({
      issues: [{ message: expect.stringContaining('chọn nhà cung cấp') }],
    });
    expect(fulfilment.applyGoodsReceipt).not.toHaveBeenCalled();
    expect(stock.post).not.toHaveBeenCalled();
  });

  it('nhận hàng vào đơn, ghi sổ garage_stock, đổi POSTED và phát sự kiện sau commit', async () => {
    const { svc, fulfilment, stock, publish, manager } = setup();
    const out = await svc.postReceipt('r1', command());

    expect(out.data).toEqual({ id: 'r1', status: 'POSTED' });
    expect(manager.findOne).toHaveBeenCalledWith(
      GarageGoodsReceipt,
      expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
    );
    expect(fulfilment.applyGoodsReceipt).toHaveBeenCalledWith(manager, 'o1', [
      { orderLineId: ORDER_LINE_1, qty: 2 },
    ]);
    expect(stock.post).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({
        documentType: 'GOODS_RECEIPT_GARAGE',
        documentId: 'r1',
        branchId: 'b1',
        lines: [
          {
            itemCode: 'P1',
            itemName: 'Phụ tùng',
            unit: 'Cái',
            qty: 2,
            unitCost: 10,
            invoiceFlag: 1,
          },
        ],
      }),
    );
    expect(publish).toHaveBeenCalledWith([
      expect.objectContaining({
        type: 'GOODS_RECEIPT_POSTED',
        actorId: 'actor',
      }),
    ]);
    expect(out.balances).toEqual([
      balance(1, 2),
      expect.objectContaining({ total: 3, used: 0, adding: 0, remaining: 3 }),
    ]);
  });

  it('phiếu không gắn đơn mua: chỉ ghi sổ tồn', async () => {
    const lines = makeLines();
    lines[0].procurementOrderLineId = null;
    const { svc, fulfilment, stock } = setup({
      receipt: makeReceipt({ garageProcurementOrderId: null }),
      lines,
    });
    await svc.postReceipt('r1', command());
    expect(fulfilment.applyGoodsReceipt).not.toHaveBeenCalled();
    expect(stock.post).toHaveBeenCalled();
  });

  it('chặn khi chi nhánh hoặc NCC khác đơn mua, không ghi sổ', async () => {
    for (const order of [
      makeOrder({ branchId: 'b2' }),
      makeOrder({ supplierId: 's9' }),
    ]) {
      const { svc, fulfilment, stock, publish } = setup({ order });
      await expect(svc.postReceipt('r1', command())).rejects.toThrow(
        BadRequestException,
      );
      expect(fulfilment.applyGoodsReceipt).not.toHaveBeenCalled();
      expect(stock.post).not.toHaveBeenCalled();
      expect(publish).not.toHaveBeenCalled();
    }
  });

  it('chặn khi dòng chưa gắn dòng đơn mua', async () => {
    const lines = makeLines();
    lines[0].procurementOrderLineId = null;
    const { svc, stock } = setup({ lines });
    await expect(svc.postReceipt('r1', command())).rejects.toThrow(
      BadRequestException,
    );
    expect(stock.post).not.toHaveBeenCalled();
  });

  it('chặn phiếu đã POSTED và phiếu không có dòng', async () => {
    const posted = setup({ receipt: makeReceipt({ status: 'POSTED' }) });
    await expect(posted.svc.postReceipt('r1', command())).rejects.toThrow();
    expect(posted.stock.post).not.toHaveBeenCalled();

    const empty = setup({ lines: [] });
    await expect(empty.svc.postReceipt('r1', command())).rejects.toThrow(
      'chưa có mặt hàng',
    );
  });

  it('ghi sổ lỗi (tồn âm, qty 0) thì không phát sự kiện và không lưu trạng thái', async () => {
    const { svc, stock, publish, manager } = setup();
    stock.post.mockRejectedValue(new Error('qty phải > 0'));
    await expect(svc.postReceipt('r1', command())).rejects.toThrow(
      'qty phải > 0',
    );
    expect(manager.save).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });
});

describe('GarageProcurementProcessService.cancelReceipt', () => {
  it('phiếu đã post: hoàn đơn mua, đảo sổ tồn, đổi CANCELLED', async () => {
    const { svc, fulfilment, stock, publish } = setup({
      receipt: makeReceipt({ status: 'POSTED' }),
    });
    const out = await svc.cancelReceipt('r1', command());
    expect(out.data).toEqual({ id: 'r1', status: 'CANCELLED' });
    expect(fulfilment.revertGoodsReceipt).toHaveBeenCalled();
    expect(stock.reverse).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        documentType: 'GOODS_RECEIPT_GARAGE',
        documentId: 'r1',
      }),
    );
    expect(publish).toHaveBeenCalledWith([
      expect.objectContaining({ type: 'GOODS_RECEIPT_CANCELLED' }),
    ]);
    expect(out.balances[0]).toEqual(balance(1, -2));
  });

  it('phiếu nháp: chỉ chuyển CANCELLED, không đụng đơn mua và sổ tồn', async () => {
    const { svc, fulfilment, stock } = setup();
    const out = await svc.cancelReceipt('r1', command());
    expect(out.data).toEqual({ id: 'r1', status: 'CANCELLED' });
    expect(fulfilment.revertGoodsReceipt).not.toHaveBeenCalled();
    expect(stock.reverse).not.toHaveBeenCalled();
  });

  it('hàng đã xuất/điều chỉnh sau phiếu: 400, không đảo sổ, không hoàn đơn mua', async () => {
    const { svc, fulfilment, stock } = setup({
      receipt: makeReceipt({ status: 'POSTED' }),
      usedAfter: 1,
    });
    await expect(svc.cancelReceipt('r1', command())).rejects.toThrow(
      'Hàng đã xuất/điều chỉnh sau khi nhập kho, không thể hoàn nhập',
    );
    expect(stock.reverse).not.toHaveBeenCalled();
    expect(fulfilment.revertGoodsReceipt).not.toHaveBeenCalled();
  });
});

describe('GarageProcurementProcessService.saveAndPost', () => {
  it('lưu rồi ghi sổ trong một transaction, trả phiếu POSTED', async () => {
    const { svc, stock } = setup();
    const save = jest.fn().mockResolvedValue({ id: 'r1' });
    const out = await svc.saveAndPost(save, null, command());
    expect(save).toHaveBeenCalledTimes(1);
    expect(stock.post).toHaveBeenCalled();
    expect(out.data).toEqual({ id: 'r1', status: 'POSTED' });
  });

  it('ghi sổ lỗi thì lỗi nổi lên (transaction rollback phiếu vừa lưu)', async () => {
    const { svc, stock } = setup();
    stock.post.mockRejectedValueOnce(new Error('lệch tồn'));
    await expect(
      svc.saveAndPost(() => Promise.resolve({ id: 'r1' }), null, command()),
    ).rejects.toThrow('lệch tồn');
  });
});

describe('GarageProcurementProcessService.postReceipt - dòng thiếu mã hàng', () => {
  it('cấp mã theo danh mục trước khi ghi sổ và lưu mã vào dòng phiếu', async () => {
    const line = Object.assign(new GarageGoodsReceiptLine(), {
      id: 'rl1',
      lineNo: 1,
      itemCode: undefined,
      itemName: 'Phụ tùng',
      unit: 'Cái',
      qtyReceived: '2',
      unitCost: '10',
      procurementOrderLineId: ORDER_LINE_1,
    });
    const { svc, stock, manager, itemResolver } = setup({ lines: [line] });
    itemResolver.resolveLines.mockResolvedValueOnce([
      { itemCode: 'PT-000001' },
    ]);

    await svc.postReceipt('r1', command());

    expect(itemResolver.resolveLines).toHaveBeenCalledWith(manager, [line]);
    expect(manager.save).toHaveBeenCalledWith(GarageGoodsReceiptLine, [line]);
    expect(stock.post).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({
        lines: [expect.objectContaining({ itemCode: 'PT-000001' })],
      }),
    );
  });

  it('mọi dòng đã có mã thì không gọi danh mục', async () => {
    const { svc, itemResolver } = setup();
    await svc.postReceipt('r1', command());
    expect(itemResolver.resolveLines).not.toHaveBeenCalled();
  });
});

describe('GarageProcurementProcessService - hợp đồng FlowResult', () => {
  it('đơn mua từ chối vượt số đặt (409 của lõi): 400 kèm issues', async () => {
    const { svc, fulfilment, publish } = setup();
    fulfilment.applyGoodsReceipt.mockRejectedValue(
      new ConflictException('Số lượng 9 vượt phần còn lại 4'),
    );
    await expect(svc.postReceipt('r1', command())).rejects.toMatchObject({
      status: 400,
      issues: [
        { code: 'RECEIPT_RULE', message: 'Số lượng 9 vượt phần còn lại 4' },
      ],
    });
    expect(publish).not.toHaveBeenCalled();
  });

  it('chạy thử: trả số dư và lỗi, không phát sự kiện', async () => {
    const dry = command({ dryRun: true });
    const ok = setup();
    const out = await ok.svc.postReceipt('r1', dry);
    expect(out).toMatchObject({
      operation: 'garage-receipt.post',
      dryRun: true,
      data: { status: 'POSTED' },
      issues: [],
    });
    expect(ok.publish).not.toHaveBeenCalled();

    const lines = makeLines();
    lines[0].qtyReceived = '9';
    const over = setup({ lines });
    over.fulfilment.applyGoodsReceipt.mockRejectedValue(
      new ConflictException('vượt'),
    );
    const blocked = await over.svc.postReceipt('r1', dry);
    expect(blocked).toMatchObject({
      data: null,
      issues: [{ code: 'RECEIPT_RULE', message: 'vượt' }],
    });
    expect(blocked.balances[0]).toEqual(balance(1, 9));
  });

  it('gửi lại cùng khóa: trả kết quả cũ, không ghi sổ hay phát sự kiện lần hai', async () => {
    const { svc, stock, publish } = setup();
    const keyed = command({ idempotencyKey: 'k1' });
    await svc.postReceipt('r1', keyed);
    const replay = await svc.postReceipt('r1', keyed);
    expect(replay).toMatchObject({
      replayed: true,
      data: { id: 'r1', status: 'POSTED' },
    });
    expect(stock.post).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it('ghi chú của lệnh lưu vào extraData.statusNote, giữ dữ liệu cũ', async () => {
    const { svc, receipt } = setup({
      receipt: makeReceipt({ extraData: { a: 1 } }),
    });
    await svc.cancelReceipt('r1', command({ note: 'nhập nhầm' }));
    expect(receipt.extraData).toEqual({ a: 1, statusNote: 'nhập nhầm' });
  });

  it('không có phiếu: 404, cả khi chạy thử', async () => {
    const { svc, manager } = setup();
    manager.findOne.mockResolvedValue(null as never);
    await expect(
      svc.cancelReceipt('r1', command({ dryRun: true })),
    ).rejects.toThrow(NotFoundException);
  });
});
