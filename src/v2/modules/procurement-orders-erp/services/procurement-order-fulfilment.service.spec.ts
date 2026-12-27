import type { DataSource, EntityManager } from 'typeorm';
import { ProcurementOrder } from '../entities/procurement-order.entity';
import { ProcurementOrderAcceptance } from '../entities/procurement-order-acceptance.entity';
import { ProcurementOrderLine } from '../entities/procurement-order-line.entity';
import { ProcurementOrderFulfilmentService } from './procurement-order-fulfilment.service';

type Row = Record<string, unknown>;

/** Kho giả trong bộ nhớ, đủ cho find/findOne/save của service. */
function setup(header: Row = {}) {
  const order: Row = {
    id: 'o1',
    status: 'ISSUED',
    closeReason: null,
    supplierInvoiceId: null,
    ...header,
  };
  const line = (id: string, lineType: string, qty: number, amount: number) => ({
    id,
    lineType,
    qtyOrdered: String(qty),
    qtyFulfilled: '0',
    amount: String(amount),
  });
  const lines: Row[] = [
    line('may', 'ASSET', 2, 100),
    line('lap', 'ASSET_COST', 1, 11),
    line('dv', 'SERVICE', 1, 5),
  ];
  const acceptances: Row[] = [];
  const manager = {
    findOne: jest.fn((entity: unknown, { where }: { where: Row }) =>
      Promise.resolve(
        entity === ProcurementOrder
          ? order
          : (acceptances.find((a) => a.id === where.id && !a.isVoided) ?? null),
      ),
    ),
    find: jest.fn((entity: unknown) =>
      Promise.resolve(
        entity === ProcurementOrderLine
          ? lines
          : acceptances.filter((a) => !a.isVoided),
      ),
    ),
    create: jest.fn((_e: unknown, rows: Row[]) => rows),
    save: jest.fn((entity: unknown, rows: Row | Row[]) => {
      if (entity === ProcurementOrderAcceptance && Array.isArray(rows)) {
        for (const row of rows) {
          acceptances.push({ id: `a${acceptances.length + 1}`, ...row });
        }
      }
      return Promise.resolve(rows);
    }),
  };
  return {
    order,
    lines,
    acceptances,
    manager: manager as unknown as EntityManager,
    service: new ProcurementOrderFulfilmentService({} as DataSource),
  };
}

describe('ProcurementOrderFulfilmentService', () => {
  it('nhận một phần rồi nhận hết: giá gốc gồm chi phí kèm, tổng khớp từng đồng', async () => {
    const t = setup();
    const take = (qty: number) =>
      t.service.acceptItems(
        t.manager,
        'o1',
        'u',
        [{ orderLineId: 'may', qty }],
        'PENDING',
      );
    await take(1);
    expect(t.acceptances).toHaveLength(1);
    expect(t.acceptances[0]).toMatchObject({
      amount: '56',
      invoiceStatus: 'PENDING',
    });
    await take(1);
    const amounts = t.acceptances.map((a) => Number(a.amount ?? 0));
    expect(amounts.reduce((s, v) => s + v, 0)).toBe(111);
    // Chi phí kèm theo tự hoàn tất, dịch vụ vẫn chờ nên đơn chưa đóng.
    expect(t.lines[1].qtyFulfilled).toBe('1');
    expect(t.order.status).toBe('ISSUED');
  });

  it('hủy lần nhận tài sản mở lại dòng chi phí kèm theo', async () => {
    const t = setup();
    await t.service.acceptItems(
      t.manager,
      'o1',
      'u',
      [{ orderLineId: 'may', qty: 2 }],
      'NONE',
    );
    await expect(
      t.service.voidAcceptance(t.manager, 'o1', 'a2', 'u', 'nhầm'),
    ).rejects.toThrow('hãy hủy lần nhận tài sản');
    await t.service.voidAcceptance(t.manager, 'o1', 'a1', 'u', 'nhầm');
    expect(t.lines.map((l) => l.qtyFulfilled)).toEqual(['0', '0', '0']);
    expect(t.acceptances.every((a) => a.isVoided)).toBe(true);
  });

  it('chặn: chi phí kèm nhận riêng, số lẻ, trùng dòng, trộn tình trạng hóa đơn', async () => {
    const t = setup();
    const accept = (
      items: { orderLineId: string; qty: number }[],
      status: 'PENDING' | 'NONE' = 'PENDING',
    ) => t.service.acceptItems(t.manager, 'o1', 'u', items, status);
    await expect(accept([{ orderLineId: 'lap', qty: 1 }])).rejects.toThrow(
      'không nhận riêng',
    );
    await expect(accept([{ orderLineId: 'may', qty: 0.5 }])).rejects.toThrow(
      'số nguyên',
    );
    await expect(
      accept([
        { orderLineId: 'may', qty: 1 },
        { orderLineId: 'may', qty: 1 },
      ]),
    ).rejects.toThrow('một lần');
    await accept([{ orderLineId: 'may', qty: 1 }]);
    await expect(
      accept([{ orderLineId: 'may', qty: 1 }], 'NONE'),
    ).rejects.toThrow('cùng tình trạng hóa đơn');
  });

  it('đơn đã gắn hóa đơn thì không nhận kiểu không có hóa đơn; ngày nhận không ở tương lai', async () => {
    const t = setup({ supplierInvoiceId: 'inv' });
    const items = [{ orderLineId: 'may', qty: 1 }];
    await expect(
      t.service.acceptItems(t.manager, 'o1', 'u', items, 'NONE'),
    ).rejects.toThrow('đã gắn hóa đơn');
    await expect(
      t.service.acceptItems(
        t.manager,
        'o1',
        'u',
        items,
        'PENDING',
        '2999-01-01',
      ),
    ).rejects.toThrow('sau hôm nay');
  });
});
