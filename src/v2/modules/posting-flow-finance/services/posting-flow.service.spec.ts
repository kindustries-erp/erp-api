import { Logger } from '@nestjs/common';
import type { DataSource } from 'typeorm';

import { FlowEventBus } from '@/v2/core/platform/flow-events';
import type { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';
import type { JournalEntryCommandService } from '@/v2/modules/journal-entries-finance/services/journal-entry-command.service';
import type { PostingRuleReaderService } from '@/v2/modules/posting-rules-finance/services/posting-rule-reader.service';
import type { CashflowPostingSourceAdapter } from '../adapters/cashflow-posting-source.adapter';
import type { InvoicePostingSourceAdapter } from '../adapters/invoice-posting-source.adapter';
import type { StockIssuePostingSourceAdapter } from '../adapters/stock-issue-posting-source.adapter';
import { PostingFlowService } from './posting-flow.service';

function setup() {
  const manager = {
    transaction: <T>(run: (m: unknown) => Promise<T>) => run(manager),
  };
  const bus = new FlowEventBus();
  const load = jest.fn().mockResolvedValue(null);
  const stock = {
    scope: 'STOCK',
    find: jest.fn().mockResolvedValue([]),
    load: jest.fn().mockResolvedValue(null),
  };
  const journal = {
    findLatest: jest.fn().mockResolvedValue(null),
    createPending: jest.fn().mockResolvedValue('new'),
    reject: jest.fn(),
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
    stock as unknown as StockIssuePostingSourceAdapter,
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
    journal.findLatest.mockResolvedValue({ id: 'e1', status: 'PENDING' });
    service.onModuleInit();
    await bus.publish([event]);
    expect(journal.createPending).not.toHaveBeenCalled();
    expect(journal.reject).toHaveBeenCalledWith(
      manager,
      'e1',
      'u',
      expect.stringContaining('Phiếu xuất kho'),
    );
  });

  it('phiếu xuất đã hủy mà bút toán đã ghi sổ: chỉ đánh dấu lệch nguồn', async () => {
    const { service, journal, manager } = setup();
    journal.findLatest.mockResolvedValue({
      id: 'e1',
      status: 'POSTED',
      isStale: false,
    });
    await service.syncStockQuietly(['i1'], 'u');
    expect(journal.setStale).toHaveBeenCalledWith(manager, 'e1', true);
    expect(journal.reject).not.toHaveBeenCalled();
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
