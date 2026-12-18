import type { DataSource } from 'typeorm';
import type {
  PostingDefaults,
  PostingEntryRecord,
  PostingJournalPort,
  PostingSource,
  PostingSourcePort,
} from '../contracts/posting-flow-core.contract';
import { fingerprintSource } from '../engines/posting.engine';
import { AbstractPostingFlowService } from './abstract-posting-flow.service';

const source: PostingSource = {
  sourceType: 'INVOICE',
  sourceId: 's1',
  scope: 'INVOICE',
  direction: 'IN',
  classificationCode: null,
  total: 100,
  preVat: 100,
  vat: 0,
  moneyAccountId: null,
  settlements: [],
  date: '2026-12-01',
  documentDate: null,
  description: 'HD1',
  subjectName: null,
  reference: null,
  branchIds: [],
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
  sourceType: 'INVOICE',
  sourceId: 's1',
  status: 'PENDING',
  manuallyEdited: false,
  isStale: false,
  fingerprint: fingerprintSource(source),
  lines: [
    { accountId: '6422', debit: 100, credit: 0, description: '' },
    { accountId: '331', debit: 0, credit: 100, description: '' },
  ],
  ...patch,
});

function setup(current: PostingEntryRecord | null) {
  const journal = {
    findLatest: jest.fn().mockResolvedValue(current),
    lockById: jest.fn().mockResolvedValue(current),
    createPending: jest.fn().mockResolvedValue('new'),
    replacePending: jest.fn().mockResolvedValue(true),
    setStale: jest.fn(),
    approve: jest.fn().mockResolvedValue('NKC-20261201-0001'),
    reject: jest.fn(),
    cancel: jest.fn(),
  };
  const port: PostingSourcePort = {
    scope: 'INVOICE',
    find: jest.fn().mockResolvedValue([source]),
    load: jest.fn().mockResolvedValue(source),
  };
  const dataSource = {
    manager: {},
    transaction: <T>(run: (m: unknown) => Promise<T>) => run({}),
  } as unknown as DataSource;
  class Flow extends AbstractPostingFlowService {
    protected readonly sources = [port];
  }
  const flow = new Flow(
    dataSource,
    {
      rules: jest.fn().mockResolvedValue([]),
      defaults: jest.fn().mockResolvedValue(defaults),
    },
    journal as unknown as PostingJournalPort,
  );
  const sync = () =>
    flow.sync(
      'INVOICE',
      { dateFrom: '2026-12-01', dateTo: '2026-12-31' },
      'u1',
    );
  return { flow, journal, port, sync };
}

describe('AbstractPostingFlowService.sync', () => {
  it('nguồn chưa có bút toán thì tạo chờ duyệt và đếm thiếu quy tắc', async () => {
    const { sync, journal } = setup(null);
    await expect(sync()).resolves.toMatchObject({
      created: 1,
      missingRules: 1,
    });
    expect(journal.createPending).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['POSTED', { status: 'POSTED' as const }],
    ['sửa tay', { manuallyEdited: true }],
  ])('bút toán %s không bị ghi đè, chỉ đánh dấu lệch', async (_, patch) => {
    const { sync, journal } = setup(entry({ ...patch, fingerprint: 'old' }));
    await expect(sync()).resolves.toMatchObject({ stale: 1, created: 0 });
    expect(journal.setStale).toHaveBeenCalledWith({}, 'e1', true);
    expect(journal.replacePending).not.toHaveBeenCalled();
    expect(journal.createPending).not.toHaveBeenCalled();
  });

  it('bút toán bị từ chối chỉ dựng lại khi nguồn đổi', async () => {
    const same = setup(entry({ status: 'REJECTED' }));
    await expect(same.sync()).resolves.toMatchObject({ skippedRejected: 1 });
    expect(same.journal.createPending).not.toHaveBeenCalled();
    const changed = setup(entry({ status: 'REJECTED', fingerprint: 'old' }));
    await expect(changed.sync()).resolves.toMatchObject({ created: 1 });
  });

  it('bút toán chờ duyệt thì dựng lại tại chỗ', async () => {
    const { sync, journal } = setup(entry());
    await expect(sync()).resolves.toMatchObject({ updated: 1 });
    expect(journal.createPending).not.toHaveBeenCalled();
  });
});

describe('AbstractPostingFlowService.approve', () => {
  it('duyệt cấp số chứng từ', async () => {
    const { flow } = setup(entry());
    await expect(flow.approve(['e1'], {}, 'u1')).resolves.toEqual([
      { id: 'e1', ok: true, entryNo: 'NKC-20261201-0001' },
    ]);
  });

  it('từ chối khi còn tài khoản tạm', async () => {
    const { flow, journal } = setup(
      entry({
        lines: [
          { accountId: 'T3', debit: 100, credit: 0, description: '' },
          { accountId: '331', debit: 0, credit: 100, description: '' },
        ],
      }),
    );
    const [result] = await flow.approve(['e1'], {}, 'u1');
    expect(result.ok).toBe(false);
    expect(journal.approve).not.toHaveBeenCalled();
  });

  it('nguồn đã đổi: đánh dấu lệch, chỉ duyệt khi xác nhận', async () => {
    const { flow, journal } = setup(entry({ fingerprint: 'old' }));
    const [refused] = await flow.approve(['e1'], {}, 'u1');
    expect(refused.ok).toBe(false);
    expect(journal.setStale).toHaveBeenCalledWith({}, 'e1', true);
    const [accepted] = await flow.approve(['e1'], { acceptStale: true }, 'u1');
    expect(accepted.ok).toBe(true);
  });
});

describe('AbstractPostingFlowService.refresh', () => {
  it('dựng lại bút toán chờ duyệt của chứng từ vừa đổi', async () => {
    const { flow, journal } = setup(entry());
    await expect(flow.refresh('INVOICE', ['s1'], 'u1')).resolves.toEqual([]);
    expect(journal.replacePending).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['chưa có', null],
    ['đã từ chối', entry({ status: 'REJECTED', fingerprint: 'old' })],
    ['đã hủy', entry({ status: 'CANCELLED' })],
  ])('bút toán %s thì không tạo mới', async (_, current) => {
    const { flow, journal } = setup(current);
    await flow.refresh('INVOICE', ['s1'], 'u1');
    expect(journal.createPending).not.toHaveBeenCalled();
    expect(journal.replacePending).not.toHaveBeenCalled();
  });

  it('bút toán đã ghi sổ chỉ bị đánh dấu lệch nguồn', async () => {
    const { flow, journal } = setup(
      entry({ status: 'POSTED', fingerprint: 'old' }),
    );
    await flow.refresh('INVOICE', ['s1'], 'u1');
    expect(journal.setStale).toHaveBeenCalledWith({}, 'e1', true);
    expect(journal.replacePending).not.toHaveBeenCalled();
  });
});
