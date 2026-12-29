import { BadRequestException } from '@nestjs/common';
import {
  GARAGE_RECEIPT_NO_INVOICE_DOCUMENT,
  ReceiptNoInvoiceService,
} from './receipt-no-invoice.service';

type Row = Record<string, any>;
const line = (over: Row = {}): Row => ({
  lineId: 'l1',
  receiptId: 'r1',
  receiptNo: 'PN-1',
  itemCode: 'PT-1',
  itemName: 'Lọc dầu',
  unit: 'Cái',
  branchId: 'b1',
  qty: 10,
  openQty: 10,
  unitCost: 50000,
  ...over,
});

function build(
  data: {
    lines?: Row[];
    onHand?: number;
    active?: Row[];
    reverseError?: Error;
    movedAway?: number;
  } = {},
) {
  const manager: any = {
    query: jest.fn((sql: string) => {
      if (sql.includes('AS "onHand"'))
        return Promise.resolve([
          {
            onHand: String(data.onHand ?? 10),
            movedAway: String(data.movedAway ?? 0),
            used: '0',
          },
        ]);
      if (sql.includes('"garage_warehouses"'))
        return Promise.resolve([
          { id: 'main', purpose: 'MAIN', isDefault: true },
          { id: 'transit', purpose: 'TRANSIT', isDefault: false },
        ]);
      if (sql.includes('AS "moved"')) return Promise.resolve(data.active ?? []);
      if (sql.includes('AS "openQty"'))
        return Promise.resolve(data.lines ?? [line()]);
      return Promise.resolve([]);
    }),
    create: (_e: unknown, row: Row) => row,
    save: jest.fn((_e: unknown, row: Row) =>
      Promise.resolve({ ...row, id: 'n1' }),
    ),
    update: jest.fn(() => Promise.resolve()),
    transaction: (work: (m: unknown) => unknown) => work('savepoint'),
  };
  const engine: any = {
    post: jest.fn((...args: any[]) =>
      Promise.resolve([
        {
          allocations: [
            { warehouseId: 'main', qty: args[3][0].qty, unitCost: 48000 },
          ],
        },
      ]),
    ),
    reverse: jest.fn(() =>
      data.reverseError ? Promise.reject(data.reverseError) : Promise.resolve(),
    ),
  };
  return { service: new ReceiptNoInvoiceService(engine), manager, engine };
}

describe('ReceiptNoInvoiceService', () => {
  it('chốt: chuyển hàng từ ngăn có hóa đơn sang không, giữ kho và giá vốn', async () => {
    const { service, manager, engine } = build();
    await expect(service.confirm(manager, ['l1'], 'u1')).resolves.toEqual([
      'n1',
      'r1',
    ]);
    const [, , ctx, [out]] = engine.post.mock.calls[0];
    const [, , , [incoming]] = engine.post.mock.calls[1];
    expect(ctx).toMatchObject({
      documentType: GARAGE_RECEIPT_NO_INVOICE_DOCUMENT,
      documentId: 'n1',
      branchId: 'b1',
    });
    expect(out).toMatchObject({ direction: 'OUT', invoiceFlag: 1, qty: 10 });
    expect(incoming).toMatchObject({
      direction: 'IN',
      invoiceFlag: 0,
      warehouseId: 'main',
      unitCost: 48000,
    });
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('hàng đã xuất một phần: chỉ chuyển phần còn, ghi số đã xuất', async () => {
    const { service, manager, engine } = build({ onHand: 6 });
    await service.confirm(manager, ['l1'], null);
    expect(engine.post.mock.calls[0][3][0].qty).toBe(6);
    expect(manager.update).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'n1' },
      { issuedQty: '4' },
    );
  });

  it('từ chối dòng không còn chờ, đã đủ hóa đơn, hoặc hàng đang ở chi nhánh khác', async () => {
    const gone = build({ lines: [] });
    await expect(
      gone.service.confirm(gone.manager, ['l1'], null),
    ).rejects.toThrow('không còn ở trạng thái chờ');
    const full = build({ lines: [line({ openQty: 0 })] });
    await expect(
      full.service.confirm(full.manager, ['l1'], null),
    ).rejects.toThrow('đã có đủ hóa đơn');
    const moved = build({ onHand: 2, movedAway: 8 });
    await expect(
      moved.service.confirm(moved.manager, ['l1'], null),
    ).rejects.toThrow('chi nhánh khác');
  });

  it('bỏ chốt: đảo chứng từ chuyển ngăn; hàng xuất hết trước khi chốt thì không có gì để đảo', async () => {
    const active = {
      id: 'n1',
      lineId: 'l1',
      receiptId: 'r1',
      receiptNo: 'PN-1',
    };
    const { service, manager, engine } = build({
      active: [{ ...active, moved: true }],
    });
    await expect(service.revert(manager, ['l1'], 'u1')).resolves.toEqual([
      'n1',
      'r1',
    ]);
    expect(engine.reverse).toHaveBeenCalledTimes(1);
    expect(manager.update).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'n1' },
      expect.objectContaining({ revertedBy: 'u1' }),
    );
    const issued = build({ active: [{ ...active, moved: false }] });
    await issued.service.revert(issued.manager, ['l1'], null);
    expect(issued.engine.reverse).not.toHaveBeenCalled();
  });

  it('không bỏ chốt được khi hóa đơn thay thế đang bù phần đã chốt', async () => {
    const { service, manager, engine } = build({
      active: [
        {
          id: 'n1',
          lineId: 'l1',
          receiptId: 'r1',
          receiptNo: 'PN-1',
          moved: true,
          offsetBy: '0001',
        },
      ],
    });
    await expect(service.revert(manager, ['l1'], null)).rejects.toThrow(
      'đang được hóa đơn 0001 bù',
    );
    expect(engine.reverse).not.toHaveBeenCalled();
  });

  it('không bỏ chốt được khi hàng đã xuất hoặc dòng chưa chốt', async () => {
    const used = build({
      active: [
        {
          id: 'n1',
          lineId: 'l1',
          receiptId: 'r1',
          receiptNo: 'PN-1',
          moved: true,
        },
      ],
      reverseError: new BadRequestException('hàng đã xuất'),
    });
    await expect(
      used.service.revert(used.manager, ['l1'], null),
    ).rejects.toThrow('PN-1: hàng đã xuất');
    expect(used.manager.update).not.toHaveBeenCalled();
    const none = build();
    await expect(
      none.service.revert(none.manager, ['l1'], null),
    ).rejects.toThrow('chưa chốt');
  });
});
