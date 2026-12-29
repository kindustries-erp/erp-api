import type { DataSource } from 'typeorm';

import type {
  PostingDefaults,
  PostingDraft,
  PostingEntryRecord,
  PostingJournalPort,
  PostingSource,
  PostingSourcePort,
} from '../contracts/posting-flow-core.contract';
import { fingerprintSource } from '../engines/posting.engine';
import { AbstractPostingFlowService } from './abstract-posting-flow.service';

const stockSource: PostingSource = {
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
    { side: 'CREDIT', accountId: '1561', amount: 500 },
  ],
};

const defaults: PostingDefaults = {
  tempPurchaseId: 'T3',
  tempSaleId: 'T2',
  tempCashId: 'T1',
  receivableId: '131',
  payableId: '331',
  tempAccountIds: ['T1', 'T2', 'T3'],
};

const entry = (
  patch: Partial<PostingEntryRecord> = {},
): PostingEntryRecord => ({
  id: 'e1',
  sourceType: 'STOCK_ISSUE',
  sourceId: 'i1',
  status: 'PENDING',
  manuallyEdited: false,
  isStale: false,
  invoiceFlag: null,
  fingerprint: fingerprintSource(stockSource),
  lines: [
    { accountId: '632', debit: 500, credit: 0, description: '' },
    { accountId: '1561', debit: 0, credit: 500, description: '' },
  ],
  ...patch,
});

function setup(current: PostingEntryRecord | null) {
  const journal = {
    findLatest: jest.fn().mockResolvedValue(current),
    findLive: jest
      .fn()
      .mockResolvedValue(
        current && ['PENDING', 'POSTED'].includes(current.status)
          ? [current]
          : [],
      ),
    partition: jest.fn(
      (_source: PostingSource, draft: PostingDraft): PostingDraft[] => [
        { ...draft, invoiceFlag: null, booked: true },
      ],
    ),
    discard: jest.fn(),
    findPair: jest.fn((_m: unknown, id: string) =>
      Promise.resolve(current ? [{ ...current, id }] : []),
    ),
    createPending: jest.fn().mockResolvedValue('new'),
    replacePending: jest.fn().mockResolvedValue(true),
    setStale: jest.fn(),
    approve: jest.fn().mockResolvedValue('NKC-20261222-0001'),
    reject: jest.fn(),
    cancel: jest.fn(),
  };
  const port = (scope: PostingSourcePort['scope'], found: PostingSource[]) => ({
    scope,
    find: jest.fn().mockResolvedValue(found),
    load: jest.fn().mockResolvedValue(found[0] ?? null),
  });
  const invoicePort = port('INVOICE', []);
  const stockPort = port('STOCK', [stockSource]);
  const manager = {
    transaction: <T>(run: (m: unknown) => Promise<T>) => run(manager),
  };
  const rules = {
    rules: jest.fn().mockResolvedValue([]),
    defaults: jest.fn().mockResolvedValue(defaults),
  };
  class Flow extends AbstractPostingFlowService {
    protected readonly sources = [invoicePort, stockPort];
  }
  const flow = new Flow(
    { transaction: manager.transaction } as unknown as DataSource,
    { claim: jest.fn().mockResolvedValue(null), save: jest.fn() },
    rules,
    journal as unknown as PostingJournalPort,
  );
  return { flow, journal, invoicePort, stockPort, manager };
}

const meta = {
  actorId: 'u1',
  idempotencyKey: 'k1',
  dryRun: false,
  note: null,
};

describe('AbstractPostingFlowService: nguồn kho (STOCK_ISSUE)', () => {
  it('sync STOCK tạo bút toán chờ duyệt từ dòng dựng sẵn, không tính là thiếu quy tắc', async () => {
    const { flow, journal, manager } = setup(null);
    const { data } = await flow.sync(
      'STOCK',
      { dateFrom: '2026-12-01', dateTo: '2026-12-31' },
      meta,
    );
    expect(data).toMatchObject({ created: 1, missingRules: 0 });
    const [, source, draft] = journal.createPending.mock.calls[0];
    expect(journal.createPending.mock.calls[0][0]).toBe(manager);
    expect(source.sourceType).toBe('STOCK_ISSUE');
    expect(draft.lines).toEqual([
      expect.objectContaining({ accountId: '632', debit: 500 }),
      expect.objectContaining({ accountId: '1561', credit: 500 }),
    ]);
    expect(draft.warnings).toEqual([]);
  });

  it('refresh STOCK nạp chứng từ bằng loại nguồn STOCK_ISSUE qua đúng cổng kho', async () => {
    const { flow, journal, stockPort, invoicePort, manager } = setup(entry());
    await flow.refresh('STOCK', ['i1'], 'u1');
    expect(stockPort.load).toHaveBeenCalledWith(manager, 'STOCK_ISSUE', 'i1');
    expect(invoicePort.load).not.toHaveBeenCalled();
    expect(journal.replacePending).toHaveBeenCalledTimes(1);
  });

  it('duyệt bút toán kho kiểm lại nguồn qua cổng kho', async () => {
    const { flow, journal, stockPort, invoicePort } = setup(entry());
    const { data } = await flow.approve(['e1'], {}, meta);
    expect(data).toEqual([
      { id: 'e1', ok: true, entryNo: 'NKC-20261222-0001' },
    ]);
    expect(stockPort.load).toHaveBeenCalledTimes(1);
    expect(invoicePort.load).not.toHaveBeenCalled();
    expect(journal.approve).toHaveBeenCalled();
  });

  it('phiếu xuất đã hủy (cổng trả null) thì không duyệt được', async () => {
    const { flow, journal, stockPort } = setup(entry());
    stockPort.load.mockResolvedValue(null);
    const { data, issues } = await flow.approve(['e1'], {}, meta);
    expect(data[0].ok).toBe(false);
    expect(issues[0].code).toBe('SOURCE_INACTIVE');
    expect(journal.approve).not.toHaveBeenCalled();
  });

  it('bút toán tay không có chứng từ nguồn: duyệt không gọi cổng nào', async () => {
    const { flow, stockPort, invoicePort, journal } = setup(
      entry({ sourceType: 'MANUAL', sourceId: null }),
    );
    await flow.approve(['e1'], {}, meta);
    expect(stockPort.load).not.toHaveBeenCalled();
    expect(invoicePort.load).not.toHaveBeenCalled();
    expect(journal.approve).toHaveBeenCalled();
  });
});
