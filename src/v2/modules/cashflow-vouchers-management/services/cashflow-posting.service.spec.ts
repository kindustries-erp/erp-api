import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';

import type { AccountingCoreService } from '@/accounting-core/services/accounting-core.service';

import type { LegacyBankTransactionMirrorService } from '../legacy/legacy-bank-transaction-mirror.service';
import { CashflowPostingService } from './cashflow-posting.service';

const ROW = {
  id: 'row-1',
  sourceType: 'BANK',
  branchIds: ['b1', 'b2'],
  transDate: '2026-12-01',
  transactedAt: new Date('2026-12-01T03:00:00Z'),
  creditAmount: '100.0000',
  debitAmount: '0',
  note: null,
  description: 'KH CK',
  referenceNumber: 'FT1',
  correspondentName: 'CTY A',
  categoryId: null,
};
const LINES = [
  { accountId: 'a1', debit: 100, credit: 0 },
  { accountId: 'a2', debit: 0, credit: 100 },
];

function setup(
  opts: {
    row?: Record<string, unknown> | null;
    accounts?: number;
    entries?: unknown[];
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
  const manager = {
    getRepository: () => repo,
    query: jest.fn(() =>
      Promise.resolve(Array(opts.accounts ?? 2).fill({ id: 'x' })),
    ),
  };
  const dataSource = {
    transaction: jest.fn((fn: (m: unknown) => unknown) =>
      Promise.resolve(fn(manager)),
    ),
  };
  const accounting = {
    deleteJournalEntryBySource: jest.fn().mockResolvedValue(undefined),
    createJournalEntriesForBranches: jest.fn().mockResolvedValue({ id: 'je' }),
    getJournalEntriesBySource: jest.fn().mockResolvedValue(opts.entries ?? []),
    reallocateJournalEntriesBySource: jest.fn().mockResolvedValue(null),
  };
  const mirror = { mirror: jest.fn().mockResolvedValue(undefined) };
  const svc = new CashflowPostingService(
    dataSource as unknown as DataSource,
    accounting as unknown as AccountingCoreService,
    mirror as unknown as LegacyBankTransactionMirrorService,
  );
  return { svc, accounting, mirror, manager, repo, locks };
}

describe('CashflowPostingService', () => {
  it('post: khóa dòng, xóa bút toán cũ, tạo bút toán chia theo branchIds trong cùng transaction', async () => {
    const { svc, accounting, manager, locks, mirror } = setup();
    await svc.post('row-1', { lines: LINES, description: ' Thu KH ' });
    expect(locks).toEqual(['pessimistic_write']);
    expect(accounting.deleteJournalEntryBySource).toHaveBeenCalledWith(
      'row-1',
      'BANK',
      manager,
    );
    expect(accounting.createJournalEntriesForBranches).toHaveBeenCalledWith(
      expect.objectContaining({
        branchIds: ['b1', 'b2'],
        date: new Date('2026-12-01'),
        description: 'Thu KH',
        sourceType: 'BANK',
        sourceId: 'row-1',
        reference: 'FT1',
        isReceipt: true,
        subjectName: 'CTY A',
      }),
      manager,
    );
    expect(mirror.mirror).not.toHaveBeenCalled();
  });

  it('post có categoryId thì lưu dòng và mirror V1', async () => {
    const { svc, repo, mirror, manager } = setup();
    await svc.post('row-1', { lines: LINES, categoryId: 'cat' });
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ categoryId: 'cat' }),
    );
    expect(mirror.mirror).toHaveBeenCalledWith(manager, ['row-1']);
  });

  it('post chặn tài khoản kế toán không tồn tại, không xóa bút toán cũ', async () => {
    const { svc, accounting } = setup({ accounts: 1 });
    await expect(svc.post('row-1', { lines: LINES })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(accounting.deleteJournalEntryBySource).not.toHaveBeenCalled();
  });

  it('unpost xóa bút toán theo nguồn; không có dòng thì 404', async () => {
    const { svc, accounting, manager } = setup();
    await expect(svc.unpost('row-1')).resolves.toMatchObject({
      postingStatus: 'UNPOSTED',
    });
    expect(accounting.deleteJournalEntryBySource).toHaveBeenCalledWith(
      'row-1',
      'BANK',
      manager,
    );
    await expect(setup({ row: null }).svc.unpost('x')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('reallocate chỉ chạy khi dòng đã có bút toán', async () => {
    const a = setup();
    await a.svc.reallocate(a.manager as never, ROW as never);
    expect(
      a.accounting.reallocateJournalEntriesBySource,
    ).not.toHaveBeenCalled();
    const b = setup({ entries: [{ id: 'je' }] });
    await b.svc.reallocate(b.manager as never, ROW as never);
    expect(b.accounting.reallocateJournalEntriesBySource).toHaveBeenCalledWith(
      'row-1',
      'BANK',
      ['b1', 'b2'],
      undefined,
      b.manager,
    );
  });
});
