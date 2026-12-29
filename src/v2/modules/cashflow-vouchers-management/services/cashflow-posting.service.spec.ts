import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { DataSource } from 'typeorm';

import { fingerprintSource } from '@/v2/core/flows/posting';
import type { JournalEntryCommandService } from '@/v2/modules/journal-entries-finance/services/journal-entry-command.service';
import type { JournalEntryQueryService } from '@/v2/modules/journal-entries-finance/services/journal-entry-query.service';
import type { CashflowPostingSourceAdapter } from '@/v2/modules/posting-flow-finance/adapters/cashflow-posting-source.adapter';

import { CashflowPostingService } from './cashflow-posting.service';

const ROW = {
  id: 'row-1',
  sourceType: 'BANK',
  branchIds: ['b1', 'b2'],
  categoryId: null,
  note: null,
  description: 'KH CK',
};
const SOURCE = {
  sourceType: 'BANK',
  sourceId: 'row-1',
  direction: 'IN',
  classificationCode: null,
  total: 100,
  preVat: 100,
  vat: 0,
  moneyAccountId: 'm',
  settlements: [],
  date: '2026-12-01',
  description: 'KH CK',
};
const LINES = [
  { accountId: 'a1', debit: 100, credit: 0 },
  { accountId: 'a2', debit: 0, credit: 100 },
];
const line = (
  id: string,
  accountId: string,
  debit: number,
  credit: number,
) => ({
  id,
  accountId,
  debit,
  credit,
  accountCode: null,
  accountName: null,
  description: '',
});

function setup(
  opts: {
    row?: Record<string, unknown> | null;
    source?: object | null;
    latest?: { status: string } | null;
    entry?: object | null;
  } = {},
) {
  const locks: string[] = [];
  const qb = {
    where: () => qb,
    andWhere: () => qb,
    setLock: (m: string) => (locks.push(m), qb),
    getOne: () =>
      Promise.resolve(opts.row === undefined ? { ...ROW } : opts.row),
  };
  const repo = {
    createQueryBuilder: () => qb,
    save: jest.fn((r: unknown) => Promise.resolve(r)),
  };
  const manager = { getRepository: () => repo };
  const dataSource = {
    manager,
    transaction: jest.fn((fn: (m: unknown) => unknown) =>
      Promise.resolve(fn(manager)),
    ),
  };
  const journal = {
    postManual: jest.fn().mockResolvedValue('je'),
    liveStatus: jest.fn().mockResolvedValue(opts.latest?.status ?? null),
    unpostSource: jest.fn().mockResolvedValue(undefined),
    reallocate: jest.fn().mockResolvedValue(undefined),
  };
  const entries = {
    findLiveBySource: jest.fn().mockResolvedValue(opts.entry ?? null),
  };
  const sources = {
    load: jest
      .fn()
      .mockResolvedValue(opts.source === undefined ? SOURCE : opts.source),
  };
  const svc = new CashflowPostingService(
    dataSource as unknown as DataSource,
    journal as unknown as JournalEntryCommandService,
    entries as unknown as JournalEntryQueryService,
    sources as unknown as CashflowPostingSourceAdapter,
  );
  return { svc, journal, manager, repo, locks };
}

describe('CashflowPostingService', () => {
  it('post: khóa dòng và tạo bút toán chờ duyệt, giữ dấu vân tay của chứng từ gốc', async () => {
    const { svc, journal, manager, locks } = setup();
    await svc.post(
      'row-1',
      { lines: LINES, description: ' Thu KH ', postingDate: '2026-12-05' },
      undefined,
      'u1',
    );
    expect(locks).toEqual(['pessimistic_write']);
    expect(journal.postManual).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({ date: '2026-12-05', description: 'Thu KH' }),
      expect.arrayContaining([expect.objectContaining({ accountId: 'a1' })]),
      fingerprintSource(SOURCE as never),
      'u1',
    );
  });

  it('post có categoryId thì lưu dòng', async () => {
    const { svc, repo, manager } = setup();
    await svc.post('row-1', { lines: LINES, categoryId: 'cat' });
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ categoryId: 'cat' }),
    );
  });

  it('post chặn dòng tiền chưa phát sinh', async () => {
    const { svc, journal } = setup({ source: null });
    await expect(svc.post('row-1', { lines: LINES })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(journal.postManual).not.toHaveBeenCalled();
  });

  it('getPosting gộp dòng chia chi nhánh và báo chờ duyệt', async () => {
    const { svc } = setup({
      entry: {
        id: 'je',
        status: 'PENDING',
        entryDate: '2026-12-01',
        lines: [
          line('1', 'a1', 50, 0),
          line('2', 'a1', 50, 0),
          line('3', 'a2', 0, 100),
        ],
      },
    });
    await expect(svc.getPosting('row-1')).resolves.toMatchObject({
      postingStatus: 'PENDING',
      totalDebit: 100,
      lines: [{ accountId: 'a1', debit: 100 }, { accountId: 'a2' }],
    });
  });

  it('unpost bỏ bút toán chờ duyệt, từ chối bút toán đã ghi sổ', async () => {
    const pending = setup({ latest: { status: 'PENDING' } });
    await pending.svc.unpost('row-1');
    expect(pending.journal.unpostSource).toHaveBeenCalled();

    const posted = setup({ latest: { status: 'POSTED' } });
    await expect(posted.svc.unpost('row-1')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(posted.journal.unpostSource).not.toHaveBeenCalled();

    await expect(setup({ row: null }).svc.unpost('x')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('reallocate chia lại trên sổ V2, vế tiền giữ ghim của danh mục', async () => {
    const pin = { accountId: '1121', branchId: 'b-dt', invoiceFlag: 1 };
    const { svc, journal, manager } = setup({
      source: {
        ...SOURCE,
        pinnedDimensions: [pin],
        bookTransferAccountId: 'id-1388',
      } as never,
    });
    await svc.reallocate(manager as never, ROW as never);
    expect(journal.reallocate).toHaveBeenCalledWith(
      manager,
      'BANK',
      'row-1',
      ['b1', 'b2'],
      { pinnedDimensions: [pin], bookTransferAccountId: 'id-1388' },
    );
  });

  it('reallocate: nguồn không còn hiệu lực thì không ghim', async () => {
    const { svc, journal, manager } = setup({ source: null });
    await svc.reallocate(manager as never, ROW as never);
    expect(journal.reallocate).toHaveBeenCalledWith(
      manager,
      'BANK',
      'row-1',
      ['b1', 'b2'],
      { pinnedDimensions: [], bookTransferAccountId: null },
    );
  });
});
