import { Logger } from '@nestjs/common';
import type { DataSource } from 'typeorm';

import { FlowEventBus } from '@/v2/core/platform/flow-events';
import type { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';
import type { JournalEntryCommandService } from '@/v2/modules/journal-entries-finance/services/journal-entry-command.service';
import type { PostingRuleReaderService } from '@/v2/modules/posting-rules-finance/services/posting-rule-reader.service';
import type { CashflowPostingSourceAdapter } from '../adapters/cashflow-posting-source.adapter';
import type { InvoicePostingSourceAdapter } from '../adapters/invoice-posting-source.adapter';
import type { StockPostingSourceAdapter } from '../adapters/stock-posting-source.adapter';
import { PostingFlowService } from './posting-flow.service';

function setup() {
  const manager = {
    query: jest.fn().mockResolvedValue([]),
    transaction: <T>(run: (m: unknown) => Promise<T>) => run(manager),
  };
  const bus = new FlowEventBus();
  const load = jest.fn().mockResolvedValue(null);
  const stock = {
    scope: 'STOCK',
    sourceTypes: ['STOCK_ISSUE', 'SERVICE_CASE', 'GARAGE_PAYMENT'],
    find: jest.fn().mockResolvedValue([]),
    load: jest.fn().mockResolvedValue(null),
  };
  const journal = {
    findLatest: jest.fn().mockResolvedValue(null),
    findLive: jest.fn().mockResolvedValue([]),
    partition: jest.fn((_source: unknown, draft: object) => [
      { ...draft, invoiceFlag: null, booked: true },
    ]),
    discard: jest.fn(),
    createPending: jest.fn().mockResolvedValue('new'),
    reject: jest.fn(),
    unpostSource: jest.fn(),
    setStale: jest.fn(),
  };
  const service = new PostingFlowService(
    manager as unknown as DataSource,
    {} as FlowIdempotencyStore,
    {
      rules: jest.fn().mockResolvedValue([]),
      defaults: jest.fn().mockResolvedValue({ tempAccountIds: [] }),
    } as unknown as PostingRuleReaderService,
    journal as unknown as JournalEntryCommandService,
    { scope: 'INVOICE', load } as unknown as InvoicePostingSourceAdapter,
    { scope: 'CASHFLOW', load } as unknown as CashflowPostingSourceAdapter,
    bus,
    stock as unknown as StockPostingSourceAdapter,
  );
  return { service, bus, load, manager, stock, journal };
}

describe('PostingFlowService nghe DOCUMENT_CHANGED', () => {
  it('dựng lại bút toán của đúng nhóm chứng từ', async () => {
    const { service, bus, load, manager } = setup();
    service.onModuleInit();
    await bus.publish([
      {
        type: 'DOCUMENT_CHANGED',
        scope: 'CASHFLOW',
        ids: ['c1'],
        actorId: 'u',
      },
      { type: 'DOCUMENT_CHANGED', scope: 'INVOICE', ids: ['i1'], actorId: 'u' },
    ]);
    expect(load.mock.calls).toEqual([
      [manager, 'BANK', 'c1'],
      [manager, 'INVOICE', 'i1'],
    ]);
  });

  it('chứng từ lỗi thì ghi log, không ném ra ngoài', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    const { service, load } = setup();
    load.mockRejectedValueOnce(new Error('db'));
    await expect(
      service.refreshQuietly('INVOICE', ['i1']),
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('1 bút toán'));
    warn.mockRestore();
    error.mockRestore();
  });
});

describe('PostingFlowService: phiếu xuất kho (STOCK)', () => {
  const stockSource = {
    sourceType: 'STOCK_ISSUE',
    sourceId: 'i1',
    scope: 'STOCK',
    direction: 'OUT',
    classificationCode: null,
    total: 500,
    preVat: 500,
    vat: 0,
    moneyAccountId: null,
    settlements: [],
    date: '2026-12-22',
    documentDate: '2026-12-22',
    description: 'GSI-1',
    subjectName: null,
    reference: 'GSI-1',
    branchIds: ['b1'],
    invoiceFlag: 0,
    lines: [
      { side: 'DEBIT', accountId: '632', amount: 500 },
      { side: 'CREDIT', accountId: '156', amount: 500 },
    ],
  };
  const event = {
    type: 'DOCUMENT_CHANGED' as const,
    scope: 'STOCK' as const,
    ids: ['i1'],
    actorId: 'u',
  };

  it('phiếu xuất vừa ghi sổ: tự tạo bút toán chờ duyệt theo id', async () => {
    const { service, bus, stock, journal, manager } = setup();
    stock.find.mockResolvedValue([stockSource]);
    stock.load.mockResolvedValue(stockSource);
    service.onModuleInit();
    await bus.publish([event]);
    expect(stock.find.mock.calls[0][1]).toMatchObject({ ids: ['i1'] });
    expect(journal.createPending).toHaveBeenCalledWith(
      manager,
      stockSource,
      expect.objectContaining({ warnings: [] }),
      'u',
    );
    expect(journal.reject).not.toHaveBeenCalled();
  });

  it('phiếu xuất đã hủy: bút toán chờ duyệt bị từ chối kèm lý do', async () => {
    const { service, bus, journal, manager } = setup();
    journal.findLive.mockResolvedValue([{ id: 'e1', status: 'PENDING' }]);
    service.onModuleInit();
    await bus.publish([event]);
    expect(journal.createPending).not.toHaveBeenCalled();
    expect(journal.reject).toHaveBeenCalledWith(
      manager,
      'e1',
      'u',
      expect.stringContaining('Chứng từ kho'),
    );
  });

  it('phiếu xuất đã hủy mà bút toán đã ghi sổ: chỉ đánh dấu lệch nguồn', async () => {
    const { service, journal, manager } = setup();
    journal.findLive.mockResolvedValue([
      { id: 'e1', status: 'POSTED', isStale: false },
    ]);
    await service.syncStockQuietly(['i1'], 'u');
    expect(journal.setStale).toHaveBeenCalledWith(manager, 'e1', true);
    expect(journal.reject).not.toHaveBeenCalled();
  });

  it('phiếu dịch vụ vừa gắn hóa đơn bán: bút toán doanh thu chờ duyệt bị gỡ, sinh lại được sau này', async () => {
    const { service, journal, manager } = setup();
    journal.findLive.mockImplementation(async (_m, type) =>
      type === 'SERVICE_CASE' ? [{ id: 'e2', status: 'PENDING' }] : [],
    );
    await service.syncStockQuietly(['c1'], 'u');
    expect(journal.unpostSource).toHaveBeenCalledWith(
      manager,
      'SERVICE_CASE',
      'c1',
      'u',
    );
    expect(journal.reject).not.toHaveBeenCalled();
  });

  it('phiếu chi theo đơn mua vừa gắn sao kê: bút toán chờ duyệt bị gỡ hẳn, gỡ sao kê thì sinh lại được', async () => {
    const { service, journal, manager } = setup();
    journal.findLive.mockImplementation(async (_m, type) =>
      type === 'GARAGE_PAYMENT' ? [{ id: 'e3', status: 'PENDING' }] : [],
    );
    await service.syncStockQuietly(['v1'], 'u');
    expect(journal.unpostSource).toHaveBeenCalledWith(
      manager,
      'GARAGE_PAYMENT',
      'v1',
      'u',
    );
    expect(journal.reject).not.toHaveBeenCalled();
  });

  it('phiếu dịch vụ gắn hóa đơn khi bút toán đã ghi sổ: chỉ báo lệch nguồn, không tự sửa sổ', async () => {
    const { service, journal, manager } = setup();
    journal.findLive.mockImplementation(async (_m, type) =>
      type === 'SERVICE_CASE'
        ? [{ id: 'e2', status: 'POSTED', isStale: false }]
        : [],
    );
    await service.syncStockQuietly(['c1'], 'u');
    expect(journal.setStale).toHaveBeenCalledWith(manager, 'e2', true);
    expect(journal.unpostSource).not.toHaveBeenCalled();
  });

  it('phiếu dịch vụ gắn hóa đơn khi một sổ đã ghi sổ: sổ chờ duyệt vẫn gỡ hẳn, không từ chối', async () => {
    const { service, journal, manager } = setup();
    journal.findLive.mockImplementation(async (_m, type) =>
      type === 'SERVICE_CASE'
        ? [
            { id: 'e1', status: 'POSTED', isStale: false },
            { id: 'e2', status: 'PENDING' },
          ]
        : [],
    );
    await service.syncStockQuietly(['c1'], 'u');
    expect(journal.setStale).toHaveBeenCalledWith(manager, 'e1', true);
    expect(journal.discard).toHaveBeenCalledWith(manager, 'e2');
    expect(journal.reject).not.toHaveBeenCalled();
  });

  it('hóa đơn bán đổi hiệu lực: dựng lại bút toán của phiếu dịch vụ và phiếu xuất gắn hóa đơn', async () => {
    const { service, bus, manager, stock } = setup();
    manager.query.mockResolvedValue([{ id: 'c1' }, { id: 'i1' }]);
    service.onModuleInit();
    await bus.publish([{ ...event, scope: 'INVOICE', ids: ['inv1'] }]);
    expect(manager.query.mock.calls[0][1]).toEqual([['inv1']]);
    expect(stock.find.mock.calls[0][1]).toMatchObject({ ids: ['c1', 'i1'] });
  });

  it('lỗi khi đồng bộ kho chỉ ghi log, không ném ra ngoài', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const { service, stock } = setup();
    stock.find.mockRejectedValue(new Error('db'));
    await expect(service.syncStockQuietly(['i1'])).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('PostingFlowService: hóa đơn tất toán số treo', () => {
  const ENV = 'GARAGE_INVOICE_ACCRUAL_FROM';
  const event = {
    type: 'DOCUMENT_CHANGED' as const,
    scope: 'STOCK' as const,
    ids: ['c1'],
    actorId: 'u',
  };
  afterEach(() => {
    delete process.env[ENV];
  });

  it('bật: phiếu đổi thì làm mới bút toán của hóa đơn liên quan', async () => {
    process.env[ENV] = '2026-12-25';
    const { service, bus, load, manager } = setup();
    manager.query.mockResolvedValue([{ id: 'inv1' }]);
    service.onModuleInit();
    await bus.publish([event]);
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('case_invoice_links_garage'),
      [['c1']],
    );
    expect(load).toHaveBeenCalledWith(manager, 'INVOICE', 'inv1');
  });

  it('chưa bật thì không đọc hóa đơn', async () => {
    const { service, bus, load } = setup();
    service.onModuleInit();
    await bus.publish([event]);
    expect(load).not.toHaveBeenCalled();
  });
});
