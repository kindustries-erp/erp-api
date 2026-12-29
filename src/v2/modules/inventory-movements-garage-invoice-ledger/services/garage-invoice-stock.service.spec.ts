import { BadRequestException } from '@nestjs/common';

import { GARAGE_INVOICE_STOCK_DOCUMENT } from '../config/inventory-movements-garage-invoice-ledger.config';
import { GarageInvoiceStockService } from './garage-invoice-stock.service';
import { InvoiceItemLinkCommandService } from './invoice-item-link-command.service';
import { InvoiceReceiptOffsetService } from './invoice-receipt-offset.service';

const ACTOR = '11111111-1111-4111-8111-111111111111';
const ENV = 'GARAGE_INVOICE_STOCK_FROM';

type Link = Record<string, any>;

interface Setup {
  invoice?: Record<string, unknown> | null;
  links?: Link[];
  line?: Record<string, unknown>;
  postError?: Error;
  reverseError?: Error;
  autoMatched?: number;
  /** Dòng hóa đơn hiện có; mặc định khớp đúng các liên kết. */
  invoiceLines?: Array<Record<string, unknown>>;
  itemError?: Error;
}

function build(setup: Setup = {}) {
  const links: Link[] = (setup.links ?? []).map((l) => ({
    invoiceId: 'inv1',
    invoiceItemId: `item-${l.id}`,
    qty: '2',
    unitCost: '100',
    postingId: null,
    note: null,
    ...l,
  }));
  const invoice =
    setup.invoice === null
      ? null
      : {
          id: 'inv1',
          direction: 'IN',
          invoiceDate: '2026-12-22',
          taxInvoiceStatus: 1,
          isDeleted: false,
          ...setup.invoice,
        };
  const manager: any = {
    query: jest.fn(async (sql: string) =>
      sql.includes('pg_advisory_xact_lock') ? [] : invoice ? [invoice] : [],
    ),
    find: jest.fn(async () => links),
    findOne: jest.fn(
      async (_e: unknown, opts: any) =>
        links.find((l) => l.invoiceItemId === opts.where.invoiceItemId) ?? null,
    ),
    create: jest.fn((_e: unknown, data: Link) => {
      const row = { id: 'new', postingId: null, note: null, ...data };
      links.push(row);
      return row;
    }),
    save: jest.fn(async (_e: unknown, row: unknown) => row),
    delete: jest.fn(async (_e: unknown, where: { id: string }) => {
      const at = links.findIndex((l) => l.id === where.id);
      if (at >= 0) links.splice(at, 1);
    }),
    transaction: jest.fn(async (work: (m: unknown) => unknown) =>
      work('savepoint'),
    ),
  };
  const dataSource = {
    manager,
    transaction: jest.fn(async (work: (m: unknown) => unknown) =>
      work(manager),
    ),
    query: jest.fn(async () => [{ id: 'inv1' }, { id: 'inv2' }]),
  };
  const engine = {
    post: jest.fn(async (..._args: any[]) => {
      if (setup.postError) throw setup.postError;
      return [{ appliedUnitCost: 80 }];
    }),
    reverse: jest.fn(async (..._args: any[]) => {
      if (setup.reverseError) throw setup.reverseError;
    }),
  };
  const matcher = {
    autoMatch: jest.fn(async () => setup.autoMatched ?? 0),
    findLine: jest.fn(async () => ({
      id: 'item-l1',
      invoiceId: 'inv1',
      direction: invoice?.direction ?? 'IN',
      description: 'Lọc dầu',
      unit: 'Cái',
      quantity: '2',
      unitPrice: '100',
      preVatAmount: '200',
      ...setup.line,
    })),
    findInvoiceLines: jest.fn(
      async () =>
        setup.invoiceLines ??
        links.map((l) => ({
          id: l.invoiceItemId,
          quantity: l.qty,
          unitPrice: l.unitCost,
        })),
    ),
    rebindOrphans: jest.fn(async (_m: unknown, rows: Link[]) => rows),
    requireItem: jest.fn(async (_m: unknown, code: string) => {
      if (setup.itemError) throw setup.itemError;
      return {
        itemCode: code.trim().toUpperCase(),
        itemName: `Tên ${code}`,
        unit: 'Cái',
      };
    }),
    learnAlias: jest.fn(),
    invoiceItemCode: jest.fn(async () => 'HD-B1'),
  };
  const bus = { publish: jest.fn() };
  const offsets = new InvoiceReceiptOffsetService(
    dataSource as never,
    engine as never,
  );
  const service = new GarageInvoiceStockService(
    dataSource as never,
    engine as never,
    matcher as never,
    bus as never,
    offsets,
  );
  const commands = new InvoiceItemLinkCommandService(
    dataSource as never,
    service,
    matcher as never,
    offsets,
  );
  return {
    service,
    commands,
    manager,
    dataSource,
    engine,
    matcher,
    links,
    bus,
  };
}

describe('GarageInvoiceStockService', () => {
  beforeEach(() => {
    process.env[ENV] = '2026-12-21';
  });
  afterAll(() => {
    delete process.env[ENV];
  });

  describe('syncInvoices', () => {
    it('hóa đơn mua: tự ghép rồi ghi tăng kho hóa đơn theo đơn giá dòng, kho chung', async () => {
      const { service, engine, matcher, links } = build({
        links: [{ id: 'l1', status: 'MATCHED', itemCode: 'PT-1' }],
        autoMatched: 1,
      });
      const result = await service.syncInvoices(['inv1', 'inv1'], ACTOR);
      expect(matcher.autoMatch).toHaveBeenCalledTimes(1);
      expect(engine.post).toHaveBeenCalledWith(
        'savepoint',
        expect.objectContaining({ ledgerScope: 'GARAGE_INVOICE' }),
        expect.objectContaining({
          branchId: null,
          documentType: GARAGE_INVOICE_STOCK_DOCUMENT,
          documentId: links[0].postingId,
          transactionDate: new Date('2026-12-22'),
          createdBy: ACTOR,
        }),
        [
          expect.objectContaining({
            itemCode: 'PT-1',
            qty: 2,
            direction: 'IN',
            transactionType: 'RECEIPT',
            unitCost: 100,
          }),
        ],
      );
      expect(links[0]).toMatchObject({ status: 'POSTED', note: null });
      expect(links[0].postingId).toMatch(/^[0-9a-f-]{36}$/);
      expect(result).toEqual({
        invoices: 1,
        matched: 1,
        posted: 1,
        short: 0,
        reversed: 0,
      });
    });

    it('hóa đơn bán: ghi giảm, lưu giá vốn sổ tính', async () => {
      const { service, engine, links } = build({
        invoice: { direction: 'OUT' },
        links: [{ id: 'l1', status: 'MATCHED', itemCode: 'PT-1' }],
      });
      await service.syncInvoices(['inv1']);
      expect(engine.post.mock.calls[0][3][0]).toMatchObject({
        direction: 'OUT',
        transactionType: 'ISSUE',
        unitCost: null,
      });
      expect(links[0]).toMatchObject({ status: 'POSTED', unitCost: '80' });
    });

    it('hóa đơn bán vượt tồn kho hóa đơn: dòng ở SHORT kèm lý do, không ném lỗi', async () => {
      const { service, links } = build({
        invoice: { direction: 'OUT' },
        links: [{ id: 'l1', status: 'MATCHED', itemCode: 'PT-1' }],
        postError: new BadRequestException('Tồn kho không đủ cho PT-1'),
      });
      const result = await service.syncInvoices(['inv1']);
      expect(links[0]).toMatchObject({
        status: 'SHORT',
        postingId: null,
        note: 'Tồn kho không đủ cho PT-1',
      });
      expect(result).toMatchObject({ posted: 0, short: 1 });
    });

    it('chạy lại khi đã ghi sổ: không ghi thêm', async () => {
      const { service, engine } = build({
        links: [
          { id: 'l1', status: 'POSTED', itemCode: 'PT-1', postingId: 'p1' },
        ],
      });
      await service.syncInvoices(['inv1']);
      expect(engine.post).not.toHaveBeenCalled();
      expect(engine.reverse).not.toHaveBeenCalled();
    });

    it('hóa đơn bị hủy: đảo số đã ghi, liên kết về MATCHED', async () => {
      const { service, engine, links } = build({
        invoice: { taxInvoiceStatus: 6 },
        links: [
          { id: 'l1', status: 'POSTED', itemCode: 'PT-1', postingId: 'p1' },
        ],
      });
      const result = await service.syncInvoices(['inv1']);
      expect(engine.reverse).toHaveBeenCalledWith(
        'savepoint',
        expect.anything(),
        expect.objectContaining({ documentId: 'p1' }),
      );
      expect(links[0]).toMatchObject({ status: 'MATCHED', postingId: null });
      expect(result.reversed).toBe(1);
    });

    it('hóa đơn mua bị hủy mà hàng đã bán hết: giữ POSTED kèm ghi chú', async () => {
      const { service, links } = build({
        invoice: { taxInvoiceStatus: 6 },
        links: [
          { id: 'l1', status: 'POSTED', itemCode: 'PT-1', postingId: 'p1' },
        ],
        reverseError: new BadRequestException('Không thể hủy: tồn không đủ'),
      });
      const result = await service.syncInvoices(['inv1']);
      expect(links[0]).toMatchObject({
        status: 'POSTED',
        postingId: 'p1',
        note: 'Không thể hủy: tồn không đủ',
      });
      expect(result.reversed).toBe(0);
    });

    it('dòng hóa đơn đã mất (hóa đơn sửa tay): đảo số đã ghi rồi bỏ liên kết', async () => {
      const { service, engine, links } = build({
        links: [
          { id: 'l1', status: 'POSTED', itemCode: 'PT-1', postingId: 'p1' },
        ],
        invoiceLines: [],
      });
      const result = await service.syncInvoices(['inv1']);
      expect(engine.reverse).toHaveBeenCalledTimes(1);
      expect(engine.post).not.toHaveBeenCalled();
      expect(links).toHaveLength(0);
      expect(result.reversed).toBe(1);
    });

    it('dòng mất mà không đảo được: giữ liên kết POSTED kèm ghi chú', async () => {
      const { service, links } = build({
        links: [
          { id: 'l1', status: 'POSTED', itemCode: 'PT-1', postingId: 'p1' },
        ],
        invoiceLines: [],
        reverseError: new BadRequestException('tồn không đủ'),
      });
      await service.syncInvoices(['inv1']);
      expect(links[0]).toMatchObject({
        status: 'POSTED',
        note: 'tồn không đủ',
      });
    });

    it('số lượng dòng đổi sau khi ghi sổ: đảo rồi ghi lại theo số mới', async () => {
      const { service, engine, links } = build({
        links: [
          { id: 'l1', status: 'POSTED', itemCode: 'PT-1', postingId: 'p1' },
        ],
        invoiceLines: [{ id: 'item-l1', quantity: '5', unitPrice: '120' }],
      });
      const result = await service.syncInvoices(['inv1']);
      expect(engine.reverse.mock.invocationCallOrder[0]).toBeLessThan(
        engine.post.mock.invocationCallOrder[0],
      );
      expect(engine.post.mock.calls[0][3][0]).toMatchObject({
        qty: 5,
        unitCost: 120,
      });
      expect(links[0]).toMatchObject({ status: 'POSTED', qty: '5' });
      expect(result).toMatchObject({ reversed: 1, posted: 1 });
    });

    it('mã hàng đã ngừng dùng: dòng giữ nguyên kèm lý do, không làm hỏng hóa đơn', async () => {
      const { service, engine, links } = build({
        links: [{ id: 'l1', status: 'MATCHED', itemCode: 'PT-1' }],
        itemError: new BadRequestException('Mã hàng PT-1 đã ngừng dùng'),
      });
      const result = await service.syncInvoices(['inv1']);
      expect(engine.post).not.toHaveBeenCalled();
      expect(links[0]).toMatchObject({
        status: 'MATCHED',
        note: 'Mã hàng PT-1 đã ngừng dùng',
      });
      expect(result).toMatchObject({ invoices: 1, posted: 0, short: 0 });
    });

    it('chưa đặt ngày bật: vẫn tự ghép nhưng không ghi sổ, không đảo sổ cũ', async () => {
      delete process.env[ENV];
      const { service, engine, matcher } = build({
        links: [
          { id: 'l1', status: 'MATCHED', itemCode: 'PT-1' },
          { id: 'l2', status: 'POSTED', itemCode: 'PT-2', postingId: 'p2' },
        ],
        invoiceLines: [],
      });
      await service.syncInvoices(['inv1']);
      expect(matcher.autoMatch).toHaveBeenCalled();
      expect(matcher.findInvoiceLines).not.toHaveBeenCalled();
      expect(engine.reverse).not.toHaveBeenCalled();
      expect(engine.post).not.toHaveBeenCalled();
    });

    it('lỗi khác của một hóa đơn không làm hỏng cả lượt', async () => {
      const { service } = build({
        links: [{ id: 'l1', status: 'MATCHED', itemCode: 'PT-1' }],
        postError: new Error('mất kết nối'),
      });
      await expect(service.syncInvoices(['inv1'])).resolves.toMatchObject({
        invoices: 0,
      });
    });

    it('hóa đơn không tồn tại: bỏ qua', async () => {
      const { service, matcher } = build({ invoice: null });
      expect((await service.syncInvoices(['x'])).posted).toBe(0);
      expect(matcher.autoMatch).not.toHaveBeenCalled();
    });
  });

  describe('setLink', () => {
    it('ghép tay dòng chưa có liên kết: tạo liên kết, học tên, ghi sổ ngay', async () => {
      const { commands, matcher, engine, links } = build();
      await commands.setLink('item-l1', { itemCode: ' pt-1 ' }, ACTOR);
      expect(matcher.learnAlias).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ id: 'item-l1' }),
        'PT-1',
        ACTOR,
      );
      expect(engine.post).toHaveBeenCalledTimes(1);
      expect(links[0]).toMatchObject({
        itemCode: 'PT-1',
        matchedBy: 'MANUAL',
        status: 'POSTED',
        updatedBy: ACTOR,
      });
      expect(matcher.autoMatch).not.toHaveBeenCalled();
    });

    it('dòng thay cho hàng khác: giữ mã thực, kho hóa đơn ghi và học tên theo món trên hóa đơn', async () => {
      const { commands, matcher, links, engine } = build();
      await commands.setLink(
        'item-l1',
        { itemCode: 'PT-1', substitute: true },
        ACTOR,
      );
      expect(matcher.learnAlias.mock.calls[0][2]).toBe('HD-B1');
      expect(links[0]).toMatchObject({
        itemCode: 'PT-1',
        invoiceItemCode: 'HD-B1',
        isSubstitute: true,
        status: 'POSTED',
      });
      expect(engine.post.mock.calls[0][3][0]).toMatchObject({
        itemCode: 'HD-B1',
        direction: 'IN',
      });
    });

    it('dòng thường không tạo món trên hóa đơn; bỏ thay thế thì kho hóa đơn về mã đã ghép', async () => {
      const { commands, matcher, links, engine } = build({
        links: [
          {
            id: 'l1',
            status: 'POSTED',
            postingId: 'p1',
            itemCode: 'PT-1',
            invoiceItemCode: 'HD-B1',
            isSubstitute: true,
          },
        ],
      });
      await commands.setLink('item-l1', { itemCode: 'PT-1' }, ACTOR);
      expect(matcher.invoiceItemCode).not.toHaveBeenCalled();
      expect(engine.reverse).toHaveBeenCalled();
      expect(links[0]).toMatchObject({
        itemCode: 'PT-1',
        invoiceItemCode: null,
        isSubstitute: false,
      });
      expect(engine.post.mock.calls.at(-1)![3][0].itemCode).toBe('PT-1');
    });

    it('bỏ qua dòng đang bù phiếu nhập: gỡ phần bù trước, bỏ đánh dấu thay thế', async () => {
      const { commands, engine, links } = build({
        links: [
          {
            id: 'l1',
            status: 'MATCHED',
            itemCode: 'PT-1',
            isSubstitute: true,
            offsetReceiptLineId: 'rl1',
            offsetQty: '2',
            offsetPostingId: 'off1',
          },
        ],
      });
      await commands.setLink('item-l1', { ignored: true }, ACTOR);
      expect(engine.reverse.mock.calls[0][2]).toMatchObject({
        documentId: 'off1',
      });
      expect(links[0]).toMatchObject({
        status: 'IGNORED',
        isSubstitute: false,
        offsetPostingId: null,
      });
    });

    it('đổi mã khi dòng đã ghi sổ: đảo số cũ rồi ghi theo mã mới', async () => {
      const { commands, engine, links } = build({
        links: [
          { id: 'l1', status: 'POSTED', itemCode: 'PT-1', postingId: 'p1' },
        ],
      });
      await commands.setLink('item-l1', { itemCode: 'PT-2' }, ACTOR);
      expect(engine.reverse.mock.invocationCallOrder[0]).toBeLessThan(
        engine.post.mock.invocationCallOrder[0],
      );
      expect(links[0]).toMatchObject({ itemCode: 'PT-2', status: 'POSTED' });
      expect(links[0].postingId).not.toBe('p1');
    });

    it('ghép lại đúng mã đã ghi sổ: không đảo, không ghi thêm', async () => {
      const { commands, engine } = build({
        links: [
          { id: 'l1', status: 'POSTED', itemCode: 'PT-1', postingId: 'p1' },
        ],
      });
      await commands.setLink('item-l1', { itemCode: 'PT-1' }, ACTOR);
      expect(engine.reverse).not.toHaveBeenCalled();
      expect(engine.post).not.toHaveBeenCalled();
    });

    it('bỏ qua dòng đã ghi sổ: đảo sổ, liên kết sang IGNORED không còn mã', async () => {
      const { commands, engine, links } = build({
        links: [
          { id: 'l1', status: 'POSTED', itemCode: 'PT-1', postingId: 'p1' },
        ],
      });
      await commands.setLink('item-l1', { ignored: true }, ACTOR);
      expect(engine.reverse).toHaveBeenCalledTimes(1);
      expect(engine.post).not.toHaveBeenCalled();
      expect(links[0]).toMatchObject({ status: 'IGNORED', itemCode: null });
    });

    it('ignored=false đưa dòng về chờ ghép: xóa liên kết để lần quét sau tự ghép lại', async () => {
      const { commands, links, manager } = build({
        links: [{ id: 'l1', status: 'IGNORED', itemCode: null }],
      });
      await commands.setLink('item-l1', { ignored: false }, ACTOR);
      expect(manager.delete).toHaveBeenCalledWith(expect.anything(), {
        id: 'l1',
      });
      expect(links).toHaveLength(0);
    });

    it('không đảo được số đã ghi: 400, không đổi mã', async () => {
      const { commands, links, manager } = build({
        links: [
          { id: 'l1', status: 'POSTED', itemCode: 'PT-1', postingId: 'p1' },
        ],
        reverseError: new BadRequestException('tồn không đủ để hoàn nhập'),
      });
      await expect(
        commands.setLink('item-l1', { itemCode: 'PT-2' }, ACTOR),
      ).rejects.toThrow('tồn không đủ để hoàn nhập');
      expect(links[0].itemCode).toBe('PT-1');
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('dòng không có số lượng: 400', async () => {
      const { commands } = build({ line: { quantity: null } });
      await expect(
        commands.setLink('item-l1', { itemCode: 'PT-1' }, ACTOR),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('gửi cả mã và ignored, hoặc không gửi gì: 400', async () => {
      const { commands, dataSource } = build();
      await expect(
        commands.setLink('item-l1', { itemCode: 'PT-1', ignored: true }, ACTOR),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        commands.setLink('item-l1', {}, ACTOR),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });
  });

  describe('assignCode', () => {
    it('dòng chưa ghép: gắn mã, học tên, ghi sổ', async () => {
      const { commands, manager, links, matcher } = build({ links: [] });
      await commands.assignCode(manager, 'item-l1', 'PT-1', ACTOR);
      expect(links[0]).toMatchObject({ itemCode: 'PT-1', matchedBy: 'MANUAL' });
      expect(matcher.learnAlias).toHaveBeenCalled();
    });

    it('dòng đã gắn đúng mã: không ghi gì', async () => {
      const { commands, manager, matcher } = build({
        links: [{ id: 'l1', status: 'POSTED', itemCode: 'PT-1' }],
      });
      await commands.assignCode(manager, 'item-l1', 'pt-1', ACTOR);
      expect(matcher.findLine).not.toHaveBeenCalled();
    });

    it('dòng gắn mã khác hoặc đã bỏ qua: 400', async () => {
      const other = build({
        links: [{ id: 'l1', status: 'POSTED', itemCode: 'PT-2' }],
      });
      await expect(
        other.commands.assignCode(other.manager, 'item-l1', 'PT-1', ACTOR),
      ).rejects.toThrow('đã gắn mã PT-2');
      const ignored = build({
        links: [{ id: 'l1', status: 'IGNORED', itemCode: null }],
      });
      await expect(
        ignored.commands.assignCode(ignored.manager, 'item-l1', 'PT-1', ACTOR),
      ).rejects.toThrow('đã được bỏ qua');
    });
  });

  it('ghép tay một dòng: sau commit báo hạch toán dựng lại bút toán của hóa đơn', async () => {
    const { commands, bus } = build({
      links: [{ id: 'l1', status: 'PENDING', itemCode: null }],
    });
    await commands.setLink('item-l1', { itemCode: 'PT-1' }, ACTOR);
    expect(bus.publish).toHaveBeenCalledWith([
      {
        type: 'DOCUMENT_CHANGED',
        scope: 'INVOICE',
        ids: ['inv1'],
        actorId: ACTOR,
      },
    ]);
  });

  describe('rescan', () => {
    it('tự ghép theo lô, chỉ khớp sổ hóa đơn có liên kết và hóa đơn lệch sổ', async () => {
      const { service, dataSource, matcher } = build({ autoMatched: 3 });
      dataSource.query
        .mockResolvedValueOnce([{ id: 'a' }, { id: 'b' }, { id: 'c' }])
        .mockResolvedValueOnce([{ id: 'inv1' }])
        .mockResolvedValueOnce([{ id: 'stale-out' }, { id: 'inv1' }]);
      const sync = jest.spyOn(service, 'syncInvoices');
      const result = await service.rescan('2026-12-01', '2026-12-31', ACTOR);
      expect(dataSource.query).toHaveBeenCalledWith(expect.any(String), [
        '2026-12-01',
        '2026-12-31',
      ]);
      expect(matcher.autoMatch).toHaveBeenCalledWith(expect.anything(), [
        'a',
        'b',
        'c',
      ]);
      // Hóa đơn lệch sổ (cần đảo) chạy trước hóa đơn trong khoảng ngày.
      expect(sync).toHaveBeenCalledWith(['stale-out', 'inv1', 'inv1'], ACTOR);
      const [linkedSql, staleSql] = dataSource.query.mock.calls
        .slice(1, 3)
        .map((c: unknown[]) => String(c[0]));
      expect(linkedSql).toContain(`ORDER BY (MIN(l."direction") = 'OUT')`);
      expect(staleSql).toContain(`ORDER BY (MIN(l."direction") = 'IN')`);
      expect(result.invoices).toBe(2);
      expect(result.matched).toBeGreaterThanOrEqual(3);
    });

    it('khoảng ngày ngược hoặc quá 366 ngày: 400', async () => {
      const { service } = build();
      await expect(
        service.rescan('2026-12-31', '2026-12-01', ACTOR),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.rescan('2025-01-01', '2026-12-31', ACTOR),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
