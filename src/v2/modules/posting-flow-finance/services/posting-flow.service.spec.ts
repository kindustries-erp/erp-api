import { Logger } from '@nestjs/common';
import type { DataSource } from 'typeorm';

import { FlowEventBus } from '@/v2/core/platform/flow-events';
import type { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';
import type { JournalEntryCommandService } from '@/v2/modules/journal-entries-finance/services/journal-entry-command.service';
import type { PostingRuleReaderService } from '@/v2/modules/posting-rules-finance/services/posting-rule-reader.service';
import type { CashflowPostingSourceAdapter } from '../adapters/cashflow-posting-source.adapter';
import type { InvoicePostingSourceAdapter } from '../adapters/invoice-posting-source.adapter';
import { PostingFlowService } from './posting-flow.service';

function setup() {
  const manager = {
    transaction: <T>(run: (m: unknown) => Promise<T>) => run(manager),
  };
  const bus = new FlowEventBus();
  const load = jest.fn().mockResolvedValue(null);
  const service = new PostingFlowService(
    manager as unknown as DataSource,
    {} as FlowIdempotencyStore,
    {
      rules: jest.fn().mockResolvedValue([]),
      defaults: jest.fn().mockResolvedValue({}),
    } as unknown as PostingRuleReaderService,
    {} as JournalEntryCommandService,
    { scope: 'INVOICE', load } as unknown as InvoicePostingSourceAdapter,
    { scope: 'CASHFLOW', load } as unknown as CashflowPostingSourceAdapter,
    bus,
  );
  return { service, bus, load, manager };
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
