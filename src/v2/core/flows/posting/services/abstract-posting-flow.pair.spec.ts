import { BadRequestException } from '@nestjs/common';
import type { DataSource } from 'typeorm';

import type {
  JournalStatus,
  PostingDefaults,
  PostingEntryRecord,
  PostingJournalPort,
} from '../contracts/posting-flow-core.contract';
import { AbstractPostingFlowService } from './abstract-posting-flow.service';

const defaults: PostingDefaults = {
  tempPurchaseId: 'T3',
  tempSaleId: 'T2',
  tempCashId: 'T1',
  receivableId: '131',
  payableId: '331',
  tempAccountIds: ['T1', 'T2', 'T3'],
};

const meta = {
  actorId: 'u1',
  idempotencyKey: 'k1',
  dryRun: false,
  note: 'lý do',
};

// Bút toán tay nên không tra chứng từ nguồn: test chỉ xét cách xử lý hai cái cùng nhau.
const entry = (
  id: string,
  status: JournalStatus,
  account = '335',
): PostingEntryRecord => ({
  id,
  sourceType: 'MANUAL',
  sourceId: 's1',
  status,
  manuallyEdited: false,
  isStale: false,
  invoiceFlag: id === 'co' ? 1 : 0,
  fingerprint: null,
  lines: [
    { accountId: account, debit: 100, credit: 0, description: '' },
    { accountId: '1388', debit: 0, credit: 100, description: '' },
  ],
});

function setup(co: PostingEntryRecord, khong: PostingEntryRecord) {
  const journal = {
    findPair: jest.fn((_m: unknown, id: string) =>
      Promise.resolve(id === 'co' ? [co, khong] : [khong, co]),
    ),
    approve: jest.fn((_m: unknown, id: string) => Promise.resolve(`NKC-${id}`)),
    reject: jest.fn(),
    cancel: jest.fn(),
    setStale: jest.fn(),
  };
  const rollbacks: string[] = [];
  const manager = {
    transaction: async <T>(run: (m: unknown) => Promise<T>) => {
      try {
        return await run(manager);
      } catch (error) {
        rollbacks.push('savepoint');
        throw error;
      }
    },
  };
  class Flow extends AbstractPostingFlowService {
    protected readonly sources = [];
  }
  const flow = new Flow(
    {
      transaction: <T>(run: (m: unknown) => Promise<T>) => run(manager),
    } as unknown as DataSource,
    { claim: jest.fn().mockResolvedValue(null), save: jest.fn() },
    { rules: jest.fn(), defaults: jest.fn().mockResolvedValue(defaults) },
    journal as unknown as PostingJournalPort,
  );
  return { flow, journal, rollbacks };
}
const idsOf = (mock: jest.Mock) => mock.mock.calls.map((c: unknown[]) => c[1]);

describe('AbstractPostingFlowService: hai bút toán cặp', () => {
  it('duyệt một cái thì cả hai ghi sổ; chọn cả hai cũng chỉ duyệt một lần', async () => {
    const { flow, journal } = setup(
      entry('co', 'PENDING'),
      entry('khong', 'PENDING'),
    );
    const { data } = await flow.approve(['co', 'khong'], {}, meta);
    expect(data).toEqual([
      { id: 'co', ok: true, entryNo: 'NKC-co' },
      { id: 'khong', ok: true, entryNo: 'NKC-khong' },
    ]);
    expect(journal.approve).toHaveBeenCalledTimes(2);
  });

  it('một cái không đạt thì không cái nào ghi sổ, lý do trỏ đúng bút toán', async () => {
    const { flow, journal } = setup(
      entry('co', 'PENDING'),
      entry('khong', 'PENDING', 'T3'),
    );
    const { data, issues } = await flow.approve(['co'], {}, meta);
    expect(data.map((d) => d.ok)).toEqual([false, false]);
    expect(issues).toMatchObject([
      { code: 'TEMP_ACCOUNT', ref: { id: 'khong' } },
    ]);
    expect(journal.approve).not.toHaveBeenCalled();
  });

  it('lỗi lúc ghi cái thứ hai thì hoàn tác cả cặp', async () => {
    const { flow, journal, rollbacks } = setup(
      entry('co', 'PENDING'),
      entry('khong', 'PENDING'),
    );
    journal.approve
      .mockResolvedValueOnce('NKC-co')
      .mockRejectedValueOnce(new BadRequestException('Tài khoản ngừng dùng.'));
    const { data } = await flow.approve(['co'], {}, meta);
    expect(data).toEqual([
      { id: 'co', ok: false, entryNo: null },
      { id: 'khong', ok: false, entryNo: null },
    ]);
    expect(rollbacks).toEqual(['savepoint']);
  });

  it('cặp cũ còn dở: duyệt nốt cái đang chờ', async () => {
    const { flow, journal } = setup(
      entry('co', 'PENDING'),
      entry('khong', 'POSTED'),
    );
    await flow.approve(['co'], {}, meta);
    expect(idsOf(journal.approve)).toEqual(['co']);
  });

  it('từ chối áp cho cả cặp, chung lý do', async () => {
    const { flow, journal } = setup(
      entry('co', 'PENDING'),
      entry('khong', 'PENDING'),
    );
    await flow.reject('khong', meta);
    expect(idsOf(journal.reject)).toEqual(['khong', 'co']);
    expect(journal.reject).toHaveBeenLastCalledWith(
      expect.anything(),
      'co',
      'u1',
      'lý do',
    );
  });

  it('không từ chối được khi cái kia đã ghi sổ', async () => {
    const { flow, journal } = setup(
      entry('co', 'PENDING'),
      entry('khong', 'POSTED'),
    );
    await expect(flow.reject('co', meta)).rejects.toMatchObject({
      issues: [{ code: 'PAIR_POSTED' }],
    });
    expect(journal.reject).not.toHaveBeenCalled();
  });

  it('hủy áp cho cái đã ghi sổ, cái đang chờ giữ nguyên', async () => {
    const both = setup(entry('co', 'POSTED'), entry('khong', 'POSTED'));
    await both.flow.cancel('co', meta);
    expect(idsOf(both.journal.cancel)).toEqual(['co', 'khong']);
    const half = setup(entry('co', 'POSTED'), entry('khong', 'PENDING'));
    await half.flow.cancel('co', meta);
    expect(idsOf(half.journal.cancel)).toEqual(['co']);
  });
});
