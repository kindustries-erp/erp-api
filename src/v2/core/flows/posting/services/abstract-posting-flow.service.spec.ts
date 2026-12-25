import { BadRequestException, Logger } from '@nestjs/common';
import type { DataSource } from 'typeorm';

import type { FlowCommandMeta } from '@/v2/core/flows/base';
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

const meta = (over: Partial<FlowCommandMeta> = {}): FlowCommandMeta => ({
  actorId: 'u1',
  idempotencyKey: 'k1',
  dryRun: false,
  note: null,
  ...over,
});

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
  invoiceFlag: null,
  fingerprint: fingerprintSource(source),
  lines: [
    { accountId: '6422', debit: 100, credit: 0, description: '' },
    { accountId: '331', debit: 0, credit: 100, description: '' },
  ],
  ...patch,
});

function setup(
  current: PostingEntryRecord | null,
  found: PostingSource[] = [source],
) {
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
    approve: jest.fn().mockResolvedValue('NKC-20261201-0001'),
    reject: jest.fn(),
    cancel: jest.fn(),
  };
  const port: PostingSourcePort = {
    scope: 'INVOICE',
    find: jest.fn().mockResolvedValue(found),
    load: jest.fn().mockResolvedValue(source),
  };
  // Manager giả: `transaction` lồng nhau là savepoint, ghi lại bước nào bị rollback.
  const rollbacks: string[] = [];
  const transaction =
    (name: string) =>
    async <T>(run: (m: unknown) => Promise<T>): Promise<T> => {
      try {
        return await run(manager);
      } catch (error) {
        rollbacks.push(name);
        throw error;
      }
    };
  const manager = { transaction: transaction('savepoint') };
  const dataSource = {
    transaction: transaction('transaction'),
  } as unknown as DataSource;
  const idempotency = {
    claim: jest.fn().mockResolvedValue(null),
    save: jest.fn().mockResolvedValue(undefined),
  };
  class Flow extends AbstractPostingFlowService {
    protected readonly sources = [port];
  }
  const flow = new Flow(
    dataSource,
    idempotency,
    {
      rules: jest.fn().mockResolvedValue([]),
      defaults: jest.fn().mockResolvedValue(defaults),
    },
    journal as unknown as PostingJournalPort,
  );
  const sync = (over: Partial<FlowCommandMeta> = {}) =>
    flow.sync(
      'INVOICE',
      { dateFrom: '2026-12-01', dateTo: '2026-12-31' },
      meta(over),
    );
  return { flow, journal, port, sync, manager, rollbacks, idempotency };
}

describe('AbstractPostingFlowService.sync', () => {
  it('nguồn chưa có bút toán thì tạo chờ duyệt và đếm thiếu quy tắc', async () => {
    const { sync, journal } = setup(null);
    await expect(sync()).resolves.toMatchObject({
      operation: 'posting.sync',
      data: { created: 1, missingRules: 1 },
      issues: [],
    });
    expect(journal.createPending).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['POSTED', { status: 'POSTED' as const }],
    ['sửa tay', { manuallyEdited: true }],
  ])('bút toán %s không bị ghi đè, chỉ đánh dấu lệch', async (_, patch) => {
    const { sync, journal, manager } = setup(
      entry({ ...patch, fingerprint: 'old' }),
    );
    await expect(sync()).resolves.toMatchObject({
      data: { stale: 1, created: 0 },
    });
    expect(journal.setStale).toHaveBeenCalledWith(manager, 'e1', true);
    expect(journal.replacePending).not.toHaveBeenCalled();
    expect(journal.createPending).not.toHaveBeenCalled();
  });

  it('bút toán bị từ chối chỉ dựng lại khi nguồn đổi', async () => {
    const same = setup(entry({ status: 'REJECTED' }));
    await expect(same.sync()).resolves.toMatchObject({
      data: { skippedRejected: 1 },
    });
    expect(same.journal.createPending).not.toHaveBeenCalled();
    const changed = setup(entry({ status: 'REJECTED', fingerprint: 'old' }));
    await expect(changed.sync()).resolves.toMatchObject({
      data: { created: 1 },
    });
  });

  it('bút toán chờ duyệt thì dựng lại tại chỗ', async () => {
    const { sync, journal } = setup(entry());
    await expect(sync()).resolves.toMatchObject({ data: { updated: 1 } });
    expect(journal.createPending).not.toHaveBeenCalled();
  });
});

describe('AbstractPostingFlowService.sync: hợp đồng flow', () => {
  it('chứng từ lỗi chỉ thành cảnh báo, không lộ lỗi hệ thống', async () => {
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    const { sync, journal, rollbacks } = setup(null, [
      { ...source, reference: 'HD-1' },
      { ...source, sourceId: 's2' },
    ]);
    journal.createPending.mockRejectedValueOnce(new Error('relation "x"'));
    const result = await sync();
    expect(result.data.created).toBe(1);
    expect(result.issues).toEqual([
      {
        code: 'ITEM_FAILED',
        severity: 'warning',
        message: 'Lỗi hệ thống, vui lòng thử lại.',
        ref: { type: 'INVOICE', id: 's1', code: 'HD-1' },
        rowNumber: null,
      },
    ]);
    expect(rollbacks).toEqual(['savepoint']);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it('dryRun rollback cả transaction và không giữ khóa', async () => {
    const { sync, rollbacks, idempotency } = setup(null);
    await expect(sync({ dryRun: true })).resolves.toMatchObject({
      dryRun: true,
      data: { created: 1 },
    });
    expect(rollbacks).toEqual(['transaction']);
    expect(idempotency.claim).not.toHaveBeenCalled();
  });

  it('gửi lại cùng khóa thì trả kết quả cũ, không quét chứng từ', async () => {
    const { sync, port, idempotency } = setup(null);
    idempotency.claim.mockResolvedValueOnce({ data: { created: 9 } });
    await expect(sync()).resolves.toMatchObject({
      replayed: true,
      data: { created: 9 },
    });
    expect(port.find).not.toHaveBeenCalled();
  });

  it('khoảng ngày sai hoặc quá nhiều chứng từ thì 400 kèm issues', async () => {
    const { flow } = setup(null);
    await expect(
      flow.sync(
        'INVOICE',
        { dateFrom: '2026-12-31', dateTo: '2026-12-01' },
        meta(),
      ),
    ).rejects.toMatchObject({ issues: [{ code: 'INVALID_RANGE' }] });
    const many = setup(
      null,
      Array.from({ length: 501 }, () => source),
    );
    await expect(many.sync()).rejects.toMatchObject({
      issues: [{ code: 'TOO_MANY_SOURCES' }],
    });
  });
});

describe('AbstractPostingFlowService.reject và cancel', () => {
  it('đổi trạng thái, lấy lý do từ ghi chú', async () => {
    const { flow, journal, manager } = setup(entry());
    await expect(
      flow.reject('e1', meta({ note: 'sai' })),
    ).resolves.toMatchObject({
      operation: 'posting.reject',
      data: { id: 'e1', status: 'REJECTED' },
    });
    expect(journal.reject).toHaveBeenCalledWith(manager, 'e1', 'u1', 'sai');
    const posted = setup(entry({ status: 'POSTED' }));
    await expect(posted.flow.cancel('e1', meta())).resolves.toMatchObject({
      data: { status: 'CANCELLED' },
    });
  });

  it('sai trạng thái thì 400 kèm issues, không ghi', async () => {
    const { flow, journal, rollbacks } = setup(entry());
    await expect(flow.cancel('e1', meta())).rejects.toMatchObject({
      status: 400,
      issues: [{ code: 'NOT_POSTED', severity: 'error', ref: { id: 'e1' } }],
    });
    expect(journal.cancel).not.toHaveBeenCalled();
    expect(rollbacks).toEqual(['transaction']);
  });
});

describe('AbstractPostingFlowService.approve', () => {
  it('duyệt cấp số chứng từ', async () => {
    const { flow } = setup(entry());
    await expect(flow.approve(['e1'], {}, meta())).resolves.toMatchObject({
      data: [{ id: 'e1', ok: true, entryNo: 'NKC-20261201-0001' }],
      issues: [],
    });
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
    const result = await flow.approve(['e1'], {}, meta());
    expect(result.data).toEqual([{ id: 'e1', ok: false, entryNo: null }]);
    expect(result.issues).toMatchObject([
      { code: 'TEMP_ACCOUNT', severity: 'warning', ref: { id: 'e1' } },
    ]);
    expect(journal.approve).not.toHaveBeenCalled();
  });

  it('nguồn đã đổi: đánh dấu lệch, chỉ duyệt khi xác nhận', async () => {
    const { flow, journal, manager, rollbacks } = setup(
      entry({ fingerprint: 'old' }),
    );
    const refused = await flow.approve(['e1'], {}, meta());
    expect(refused.data[0].ok).toBe(false);
    expect(refused.issues[0].code).toBe('SOURCE_CHANGED');
    expect(journal.setStale).toHaveBeenCalledWith(manager, 'e1', true);
    expect(rollbacks).toEqual([]);
    const accepted = await flow.approve(['e1'], { acceptStale: true }, meta());
    expect(accepted.data[0].ok).toBe(true);
  });

  it('một bút toán lỗi không hủy cả lô', async () => {
    const { flow, journal, rollbacks } = setup(entry());
    journal.approve.mockRejectedValueOnce(
      new BadRequestException('Có tài khoản đã ngừng dùng.'),
    );
    const result = await flow.approve(['e1', 'e2', 'e2'], {}, meta());
    expect(result.data.map((d) => [d.id, d.ok])).toEqual([
      ['e1', false],
      ['e2', true],
    ]);
    expect(result.issues).toMatchObject([
      { code: 'ITEM_FAILED', message: 'Có tài khoản đã ngừng dùng.' },
    ]);
    expect(rollbacks).toEqual(['savepoint']);
  });
});

describe('AbstractPostingFlowService.refresh', () => {
  it('dựng lại bút toán chờ duyệt của chứng từ vừa đổi', async () => {
    const { flow, journal } = setup(entry());
    await expect(flow.refresh('INVOICE', ['s1'], 'u1')).resolves.toMatchObject({
      issues: [],
    });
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
    const { flow, journal, manager } = setup(
      entry({ status: 'POSTED', fingerprint: 'old' }),
    );
    await flow.refresh('INVOICE', ['s1'], 'u1');
    expect(journal.setStale).toHaveBeenCalledWith(manager, 'e1', true);
    expect(journal.replacePending).not.toHaveBeenCalled();
  });
});

describe('AbstractPostingFlowService: tài khoản đã tách', () => {
  const split = (ids: string[]) => {
    defaults.splitAccountIds = ids;
  };
  afterEach(() => {
    delete defaults.splitAccountIds;
  });

  it('bút toán dính tài khoản tách dùng vân tay có chi nhánh và cờ hóa đơn', async () => {
    split(['331']);
    const { sync, journal } = setup(null);
    await sync();
    expect(journal.createPending.mock.calls[0][2].fingerprint).toBe(
      fingerprintSource(source, true),
    );
  });

  it('bút toán không dính tài khoản tách giữ vân tay cũ', async () => {
    split(['156']);
    const { sync, journal } = setup(null);
    await sync();
    expect(journal.createPending.mock.calls[0][2].fingerprint).toBe(
      fingerprintSource(source),
    );
  });

  it('bật tách sau khi ghi sổ không làm bút toán đã ghi sổ thành lệch nguồn', async () => {
    split(['331']);
    const { sync, journal } = setup(entry({ status: 'POSTED' }));
    await expect(sync()).resolves.toMatchObject({ data: { unchanged: 1 } });
    expect(journal.setStale).not.toHaveBeenCalled();
  });

  it('đổi chi nhánh làm bút toán sửa tay dính tài khoản tách thành lệch nguồn', async () => {
    split(['331']);
    const { sync, journal, manager } = setup(
      entry({
        manuallyEdited: true,
        fingerprint: fingerprintSource({ ...source, branchIds: ['pq'] }, true),
      }),
    );
    await expect(sync()).resolves.toMatchObject({ data: { stale: 1 } });
    expect(journal.setStale).toHaveBeenCalledWith(manager, 'e1', true);
  });

  it('không duyệt khi còn dòng ở tài khoản đã tách', async () => {
    split(['331']);
    const { flow, journal } = setup(entry());
    const result = await flow.approve(['e1'], {}, meta());
    expect(result.data).toEqual([{ id: 'e1', ok: false, entryNo: null }]);
    expect(result.issues).toMatchObject([
      { code: 'CHILD_ACCOUNT_MISSING', severity: 'warning' },
    ]);
    expect(journal.approve).not.toHaveBeenCalled();
  });

  it('duyệt được bút toán mang vân tay có chiều khi nguồn không đổi', async () => {
    const { flow } = setup(
      entry({ fingerprint: fingerprintSource(source, true) }),
    );
    const result = await flow.approve(['e1'], {}, meta());
    expect(result.data[0].ok).toBe(true);
  });
});

describe('AbstractPostingFlowService: tài khoản tổng hợp', () => {
  afterEach(() => {
    delete defaults.parentAccountIds;
  });

  it('không duyệt khi còn dòng ở tài khoản có tài khoản chi tiết', async () => {
    const current = entry();
    defaults.parentAccountIds = [current.lines[0].accountId];
    const { flow, journal } = setup(current);
    const result = await flow.approve(['e1'], {}, meta());
    expect(result.data[0].ok).toBe(false);
    expect(result.issues).toMatchObject([
      { code: 'PARENT_ACCOUNT', severity: 'warning' },
    ]);
    expect(journal.approve).not.toHaveBeenCalled();
  });
});

describe('AbstractPostingFlowService.sync: mỗi sổ một bút toán', () => {
  const twoBooks = (
    _source: PostingSource,
    draft: PostingDraft,
  ): PostingDraft[] =>
    ([1, 0] as const).map((invoiceFlag) => ({
      ...draft,
      invoiceFlag,
      booked: true,
    }));

  it('chứng từ nằm ở hai sổ thì tạo hai bút toán, mỗi sổ một cái', async () => {
    const { sync, journal } = setup(null);
    journal.partition.mockImplementation(twoBooks);
    await expect(sync()).resolves.toMatchObject({ data: { created: 1 } });
    expect(journal.createPending).toHaveBeenCalledTimes(2);
    const books = journal.createPending.mock.calls.map(
      (call: unknown[]) => (call[2] as PostingDraft).invoiceFlag,
    );
    expect(books).toEqual([1, 0]);
  });

  it('bút toán cũ còn trộn hai sổ đang chờ duyệt thì bỏ rồi dựng lại theo sổ', async () => {
    const { sync, journal } = setup(entry());
    journal.partition.mockImplementation(twoBooks);
    journal.findLatest.mockResolvedValue(null);
    await sync();
    expect(journal.discard).toHaveBeenCalledWith(expect.anything(), 'e1');
    expect(journal.createPending).toHaveBeenCalledTimes(2);
  });

  it('bút toán cũ trộn hai sổ đã ghi sổ thì chỉ đánh dấu lệch, không dựng thêm', async () => {
    const { sync, journal } = setup(entry({ status: 'POSTED' }));
    journal.partition.mockImplementation(twoBooks);
    await expect(sync()).resolves.toMatchObject({ data: { stale: 1 } });
    expect(journal.setStale).toHaveBeenCalledWith(
      expect.anything(),
      'e1',
      true,
    );
    expect(journal.createPending).not.toHaveBeenCalled();
    expect(journal.discard).not.toHaveBeenCalled();
  });

  it('bút toán cũ chưa tách đã bị từ chối thì không dựng lại khi nguồn không đổi', async () => {
    const rejected = entry({ status: 'REJECTED' });
    const { sync, journal } = setup(rejected);
    journal.partition.mockImplementation(twoBooks);
    journal.findLatest.mockImplementation(
      (_m: unknown, _t: unknown, _i: unknown, book?: number | null) =>
        Promise.resolve(book === null ? rejected : null),
    );
    await expect(sync()).resolves.toMatchObject({
      data: { skippedRejected: 1 },
    });
    expect(journal.createPending).not.toHaveBeenCalled();
  });

  const byBook =
    (books: Record<string, PostingEntryRecord | null>) =>
    (_m: unknown, _t: unknown, _i: unknown, book?: number | null) =>
      Promise.resolve(books[String(book)] ?? null);

  it('chứng từ một sổ: bút toán cũ chưa ghi sổ đã ghi sổ thì dùng tiếp, không báo lệch', async () => {
    const legacy = entry({ status: 'POSTED' });
    const { sync, journal } = setup(legacy);
    journal.partition.mockImplementation((_s: PostingSource, draft) => [
      { ...draft, invoiceFlag: 1, booked: true },
    ]);
    journal.findLatest.mockImplementation(byBook({ null: legacy }));
    await expect(sync()).resolves.toMatchObject({ data: { unchanged: 1 } });
    expect(journal.setStale).not.toHaveBeenCalled();
    expect(journal.createPending).not.toHaveBeenCalled();
    expect(journal.discard).not.toHaveBeenCalled();
  });

  it('làm mới chứng từ vừa thành hai sổ: tạo thêm bút toán của sổ còn thiếu', async () => {
    const own = entry({ invoiceFlag: 1 });
    const { flow, journal } = setup(own);
    journal.partition.mockImplementation(twoBooks);
    journal.findLatest.mockImplementation(byBook({ 1: own }));
    await flow.refresh('INVOICE', ['s1'], 'u1');
    expect(journal.replacePending).toHaveBeenCalledTimes(1);
    expect(journal.createPending).toHaveBeenCalledTimes(1);
    expect(
      (journal.createPending.mock.calls[0][2] as PostingDraft).invoiceFlag,
    ).toBe(0);
  });

  it('làm mới chứng từ về một sổ: bỏ bút toán chờ duyệt của sổ thừa', async () => {
    const extra = entry({ id: 'e0', invoiceFlag: 0 });
    const own = entry({ invoiceFlag: 1 });
    const { flow, journal } = setup(own);
    journal.findLive.mockResolvedValue([own, extra]);
    journal.partition.mockImplementation((_s: PostingSource, draft) => [
      { ...draft, invoiceFlag: 1, booked: true },
    ]);
    journal.findLatest.mockImplementation(byBook({ 1: own }));
    await flow.refresh('INVOICE', ['s1'], 'u1');
    expect(journal.discard).toHaveBeenCalledWith(expect.anything(), 'e0');
  });
});
