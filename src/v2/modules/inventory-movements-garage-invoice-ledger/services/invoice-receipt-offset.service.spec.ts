import { BadRequestException } from '@nestjs/common';

import {
  GARAGE_INVOICE_OFFSET_DOCUMENT,
  InvoiceReceiptOffsetService,
} from './invoice-receipt-offset.service';

const ACTOR = '11111111-1111-4111-8111-111111111111';
const LINE = '22222222-2222-4222-8222-222222222222';

type Row = Record<string, any>;

const WAREHOUSES = [
  { id: 'main', purpose: 'MAIN', isDefault: true },
  { id: 'defect', purpose: 'DEFECT', isDefault: false },
  { id: 'transit', purpose: 'TRANSIT', isDefault: false },
];

const invoiceOf = (over: Row = {}) => ({
  id: 'inv1',
  direction: 'IN',
  invoiceDate: '2026-12-22',
  taxInvoiceStatus: 1,
  isDeleted: false,
  ...over,
});

const linkOf = (over: Row = {}): any => ({
  id: 'l1',
  invoiceItemId: 'ii1',
  itemCode: 'PT-1',
  qty: '5',
  note: null,
  offsetReceiptLineId: null,
  offsetQty: null,
  offsetPostingId: null,
  ...over,
});

function build(
  setup: {
    receipt?: Row | null;
    postError?: Error;
    reverseError?: Error;
    onHand?: string;
    movedAway?: string;
    used?: string;
  } = {},
) {
  const receipt =
    setup.receipt === null
      ? null
      : {
          id: LINE,
          receiptId: 'r1',
          receiptNo: 'PN-001',
          receiptDate: '2026-12-20',
          branchId: 'b1',
          status: 'POSTED',
          itemCode: 'PT-1',
          itemName: 'Lọc dầu',
          unit: 'Cái',
          qtyReceived: '4',
          unitCost: '100',
          noInvoiceQty: '4',
          usedQty: '1',
          ...setup.receipt,
        };
  const manager: any = {
    query: jest.fn(async (sql: string) => {
      if (sql.includes('pg_advisory_xact_lock')) return [];
      if (sql.includes('"finance_invoice_items" WHERE')) return [{ id: 'ii1' }];
      if (sql.includes('AS "onHand"'))
        return [
          {
            onHand: setup.onHand ?? '10',
            movedAway: setup.movedAway ?? '0',
            used: setup.used ?? '0',
          },
        ];
      if (sql.includes('"garage_warehouses"')) return WAREHOUSES;
      return receipt ? [receipt] : [];
    }),
    save: jest.fn(async (_e: unknown, row: unknown) => row),
    transaction: jest.fn(async (work: (m: unknown) => unknown) =>
      work('savepoint'),
    ),
  };
  const engine = {
    post: jest.fn(async (..._args: any[]) => {
      if (setup.postError) throw setup.postError;
      const [line] = _args[3];
      return [
        {
          appliedUnitCost: 90,
          allocations: [{ warehouseId: 'main', qty: line.qty, unitCost: 90 }],
        },
      ];
    }),
    reverse: jest.fn(async (..._args: any[]) => {
      if (setup.reverseError) throw setup.reverseError;
    }),
  };
  const dataSource = {
    query: jest.fn(async (..._args: any[]) => [] as Row[]),
  };
  const service = new InvoiceReceiptOffsetService(
    dataSource as never,
    engine as never,
  );
  return { service, manager, engine, dataSource };
}

const dto = (over: Row = {}) => ({
  itemCode: 'PT-1',
  substitute: true,
  offsetReceiptLineId: LINE,
  offsetQty: 3,
  ...over,
});

describe('InvoiceReceiptOffsetService', () => {
  describe('apply', () => {
    it('chuyển đúng số lượng từ ngăn Y=0 sang Y=1, giữ giá vốn đã xuất', async () => {
      const { service, manager, engine } = build();
      const link = linkOf();
      await service.apply(manager, link, invoiceOf(), dto(), ACTOR);

      expect(engine.post).toHaveBeenCalledTimes(2);
      const [, , ctx, [out]] = engine.post.mock.calls[0];
      const [, , , [incoming]] = engine.post.mock.calls[1];
      expect(ctx).toMatchObject({
        branchId: 'b1',
        documentType: GARAGE_INVOICE_OFFSET_DOCUMENT,
        createdBy: ACTOR,
      });
      expect(out).toMatchObject({
        itemCode: 'PT-1',
        qty: 3,
        direction: 'OUT',
        invoiceFlag: 0,
        transactionType: 'ADJUSTMENT',
        warehouseOrder: ['main', 'defect'],
      });
      expect(incoming).toMatchObject({
        qty: 3,
        direction: 'IN',
        invoiceFlag: 1,
        unitCost: 90,
        warehouseId: 'main',
      });
      expect(link).toMatchObject({
        offsetReceiptLineId: LINE,
        offsetQty: '3',
        offsetIssuedQty: null,
        offsetPostingId: ctx.documentId,
      });
    });

    it('ngày chuyển ngăn là ngày muộn hơn giữa hóa đơn và phiếu nhập', async () => {
      const { service, manager, engine } = build({
        receipt: { receiptDate: '2026-12-25' },
      });
      await service.apply(manager, linkOf(), invoiceOf(), dto(), ACTOR);
      expect(engine.post.mock.calls[0][2].transactionDate).toEqual(
        new Date('2026-12-25'),
      );
    });

    it('không gửi dòng phiếu nhập thì không làm gì', async () => {
      const { service, manager, engine } = build();
      await service.apply(
        manager,
        linkOf(),
        invoiceOf(),
        dto({ offsetReceiptLineId: undefined }),
        ACTOR,
      );
      expect(engine.post).not.toHaveBeenCalled();
    });

    it.each([
      ['không đánh dấu thay thế', dto({ substitute: false }), {}, {}],
      ['hóa đơn bán ra', dto(), { direction: 'OUT' }, {}],
      ['hóa đơn đã hủy', dto(), { isDeleted: true }, {}],
      ['số lượng bù vượt dòng hóa đơn', dto({ offsetQty: 6 }), {}, {}],
      ['thiếu số lượng bù', dto({ offsetQty: undefined }), {}, {}],
      ['phiếu nhập đã hủy', dto(), {}, { status: 'CANCELLED' }],
      ['dòng phiếu nhập có hóa đơn', dto(), {}, { noInvoiceQty: '0' }],
      ['khác mã hàng', dto(), {}, { itemCode: 'PT-9' }],
      ['vượt phần chưa bù của dòng phiếu nhập', dto(), {}, { usedQty: '2' }],
    ])('từ chối khi %s', async (_name, body, invoice, receipt) => {
      const { service, manager, engine } = build({ receipt });
      const link = linkOf();
      await expect(
        service.apply(manager, link, invoiceOf(invoice), body, ACTOR),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(engine.post).not.toHaveBeenCalled();
      expect(link.offsetPostingId).toBeNull();
    });

    it('không tìm thấy dòng phiếu nhập thì 400', async () => {
      const { service, manager } = build({ receipt: null });
      await expect(
        service.apply(manager, linkOf(), invoiceOf(), dto(), ACTOR),
      ).rejects.toThrow('Không tìm thấy dòng phiếu nhập.');
    });

    it('sổ kho từ chối lúc chuyển ngăn thì 400, liên kết không đổi', async () => {
      const { service, manager } = build({
        postError: new BadRequestException('Tồn PT-1 không đủ'),
      });
      const link = linkOf();
      await expect(
        service.apply(manager, link, invoiceOf(), dto(), ACTOR),
      ).rejects.toThrow(/Không chuyển được hàng.*Tồn PT-1 không đủ/);
      expect(link.offsetPostingId).toBeNull();
    });

    it('hàng đã xuất một phần: chỉ chuyển ngăn phần còn trong kho, phần còn lại ghi là đã xuất', async () => {
      const { service, manager, engine } = build({ onHand: '1' });
      const link = linkOf();
      await service.apply(manager, link, invoiceOf(), dto(), ACTOR);
      expect(engine.post).toHaveBeenCalledTimes(2);
      expect(engine.post.mock.calls[0][3][0]).toMatchObject({
        qty: 1,
        direction: 'OUT',
        invoiceFlag: 0,
      });
      expect(link).toMatchObject({ offsetQty: '3', offsetIssuedQty: '2' });
      expect(link.offsetPostingId).toBeTruthy();
    });

    it('hàng đã điều chuyển đi mà chưa xuất dùng: chặn, không ghi nhầm là đã xuất', async () => {
      const { service, manager, engine } = build({
        onHand: '1',
        movedAway: '2',
        used: '0',
      });
      const link = linkOf();
      await expect(
        service.apply(manager, link, invoiceOf(), dto(), ACTOR),
      ).rejects.toThrow('đang chuyển hoặc đã sang chi nhánh khác');
      expect(engine.post).not.toHaveBeenCalled();
      expect(link.offsetPostingId).toBeNull();
    });

    it('hàng đã xuất hết: không đụng sổ kho nhưng vẫn ghi nhận phần bù', async () => {
      const { service, manager, engine } = build({ onHand: '0' });
      const link = linkOf();
      await service.apply(manager, link, invoiceOf(), dto(), ACTOR);
      expect(engine.post).not.toHaveBeenCalled();
      expect(link).toMatchObject({
        offsetReceiptLineId: LINE,
        offsetQty: '3',
        offsetIssuedQty: '3',
      });
      expect(link.offsetPostingId).toBeTruthy();
    });
  });

  describe('release', () => {
    it('đảo chứng từ chuyển ngăn rồi xóa thông tin bù', async () => {
      const { service, manager, engine } = build();
      const link = linkOf({
        offsetReceiptLineId: LINE,
        offsetQty: '3',
        offsetPostingId: 'p1',
      });
      await service.release(manager, link, invoiceOf(), ACTOR);
      expect(engine.reverse.mock.calls[0][2]).toMatchObject({
        documentType: GARAGE_INVOICE_OFFSET_DOCUMENT,
        documentId: 'p1',
      });
      expect(link).toMatchObject({
        offsetReceiptLineId: null,
        offsetQty: null,
        offsetPostingId: null,
      });
    });

    it('chưa chuyển ngăn thì chỉ xóa thông tin, không đụng sổ', async () => {
      const { service, manager, engine } = build();
      await service.release(manager, linkOf(), invoiceOf(), ACTOR);
      expect(engine.reverse).not.toHaveBeenCalled();
    });

    it('hàng Y=1 đã xuất: release ném 400, tryRelease giữ nguyên kèm ghi chú', async () => {
      const { service, manager } = build({
        reverseError: new BadRequestException('tồn PT-1 không đủ để hoàn nhập'),
      });
      const link = linkOf({ offsetPostingId: 'p1', offsetQty: '3' });
      await expect(
        service.release(manager, link, invoiceOf(), ACTOR),
      ).rejects.toThrow(/Không gỡ được phần bù/);
      expect(await service.tryRelease(manager, link, invoiceOf(), ACTOR)).toBe(
        false,
      );
      expect(link.offsetPostingId).toBe('p1');
      expect(link.note).toMatch(/Không gỡ được phần bù/);
    });
  });

  describe('same', () => {
    const { service } = build();
    const posted = linkOf({
      offsetReceiptLineId: LINE,
      offsetQty: '3',
      offsetPostingId: 'p1',
    });

    it('cùng mã, cùng dòng phiếu nhập, cùng số lượng là không đổi', () => {
      expect(service.same(posted, 'PT-1', dto())).toBe(true);
      expect(service.same(linkOf(), 'PT-1', { itemCode: 'PT-1' })).toBe(true);
    });

    it('đổi mã, đổi số lượng, bỏ bù hoặc bỏ đánh dấu thay thế là đổi', () => {
      expect(service.same(posted, 'PT-2', dto())).toBe(false);
      expect(service.same(posted, 'PT-1', dto({ offsetQty: 2 }))).toBe(false);
      expect(service.same(posted, 'PT-1', { itemCode: 'PT-1' })).toBe(false);
      expect(service.same(posted, 'PT-1', dto({ substitute: false }))).toBe(
        false,
      );
      expect(service.same(linkOf(), 'PT-1', dto())).toBe(false);
      expect(service.same(linkOf(), 'PT-1', dto({ substitute: false }))).toBe(
        false,
      );
    });
  });

  describe('reconcile', () => {
    const offsetLink = (over: Row = {}) =>
      linkOf({ offsetPostingId: 'p1', offsetQty: '3', ...over });

    it('hóa đơn còn hiệu lực, dòng còn và đủ số lượng: giữ nguyên', async () => {
      const { service, manager, engine } = build();
      await service.reconcile(manager, invoiceOf(), [offsetLink()], ACTOR);
      expect(engine.reverse).not.toHaveBeenCalled();
    });

    it.each([
      ['hóa đơn bị xóa', { isDeleted: true }, {}],
      ['dòng hóa đơn mất', {}, { invoiceItemId: 'gone' }],
      ['số lượng dòng giảm dưới số đã bù', {}, { qty: '2' }],
    ])('%s: gỡ phần bù và lưu liên kết', async (_name, invoice, link) => {
      const { service, manager, engine } = build();
      const row = offsetLink(link);
      await service.reconcile(manager, invoiceOf(invoice), [row], ACTOR);
      expect(engine.reverse).toHaveBeenCalledTimes(1);
      expect(row.offsetPostingId).toBeNull();
      expect(manager.save).toHaveBeenCalled();
    });

    it('không có liên kết nào đang bù thì không truy vấn', async () => {
      const { service, manager } = build();
      await service.reconcile(manager, invoiceOf(), [linkOf()], ACTOR);
      expect(manager.query).not.toHaveBeenCalled();
    });
  });

  it('candidates: trần bù là phần chưa bù của dòng phiếu nhập, kèm số đã xuất khỏi ngăn Y=0', async () => {
    const { service, dataSource } = build();
    dataSource.query.mockResolvedValue([
      {
        id: LINE,
        receiptNo: 'PN-001',
        qtyReceived: '4',
        noInvoiceQty: '4',
        usedQty: '1',
        unitCost: '100',
        onHandNoInvoice: '2',
        sameSupplier: true,
      },
    ]);
    const { items } = await service.candidates('ii1', ' PT-1 ');
    expect(dataSource.query.mock.calls[0][1]).toEqual(['ii1', 'PT-1']);
    expect(items[0]).toMatchObject({
      remainingQty: 3,
      onHandNoInvoice: 2,
      maxOffsetQty: 3,
      issuedQty: 1,
      sameSupplier: true,
    });
  });

  it('byReceipt trả các dòng hóa đơn đang bù, số lượng dạng số', async () => {
    const { service, dataSource } = build();
    dataSource.query.mockResolvedValue([
      {
        receiptLineId: LINE,
        qty: '3.000',
        issuedQty: '1.000',
        invoiceNo: '000123',
      },
    ]);
    expect((await service.byReceipt('r1')).items[0]).toMatchObject({
      receiptLineId: LINE,
      qty: 3,
      issuedQty: 1,
      invoiceNo: '000123',
    });
  });
});
