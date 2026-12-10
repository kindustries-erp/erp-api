import { NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';

import { masterBalancesSql } from '../helpers/cashflow-master.sql';
import {
  ErpBankAccount,
  ErpBankAccountBalance,
  ErpCashBook,
} from '../legacy/legacy-cashflow-masters';
import { CashflowMasterService } from './cashflow-master.service';

function setup(
  opts: {
    rows?: unknown[];
    found?: Record<string, unknown> | null;
    balance?: Record<string, unknown> | null;
  } = {},
) {
  const saved: { target: unknown; row: Record<string, unknown> }[] = [];
  const repoFor = (target: unknown) => ({
    create: jest.fn((x: Record<string, unknown>) => ({ ...x })),
    save: jest.fn((row: Record<string, unknown>) => {
      saved.push({ target, row });
      return Promise.resolve({ id: row.id ?? 'new-id', ...row });
    }),
    findOne: jest.fn(() =>
      Promise.resolve(
        target === ErpBankAccountBalance
          ? (opts.balance ?? null)
          : (opts.found ?? null),
      ),
    ),
  });
  const repos = new Map<unknown, ReturnType<typeof repoFor>>();
  const manager = {
    getRepository: jest.fn((t: unknown) => {
      if (!repos.has(t)) repos.set(t, repoFor(t));
      return repos.get(t);
    }),
  };
  const dataSource = {
    query: jest.fn().mockResolvedValue(opts.rows ?? []),
    transaction: jest.fn((fn: (m: unknown) => unknown) =>
      Promise.resolve(fn(manager)),
    ),
  };
  const svc = new CashflowMasterService(dataSource as unknown as DataSource);
  return { svc, dataSource, saved, manager, repos };
}

describe('CashflowMasterService.list', () => {
  it('tính biến động và số dư cuối từ dòng SQL; ngày chỉ lấy phần YYYY-MM-DD', async () => {
    const { svc, dataSource } = setup({
      rows: [{ id: 'a', openingBalance: 100, totalCredit: 50, totalDebit: 20 }],
    });
    const [row] = await svc.list('BANK', {
      startDate: '2026-11-01T00:00:00Z',
      endDate: '2026-11-30',
    });
    expect(row).toMatchObject({ netChange: 30, currentBalance: 130 });
    expect(dataSource.query).toHaveBeenCalledWith(masterBalancesSql('BANK'), [
      null,
      '2026-11-01',
      '2026-11-30',
    ]);
  });

  it('SQL tính trên dòng tiền v2 theo ngày VN, không đọc bảng V1', () => {
    for (const kind of ['BANK', 'CASH'] as const) {
      const sql = masterBalancesSql(kind);
      expect(sql).toContain('FROM cashflow_vouchers_management v');
      expect(sql).toContain('v.trans_date');
      expect(sql).not.toContain('erp_bank_transactions');
    }
    expect(masterBalancesSql('CASH')).toContain('erp_cash_book_balances');
  });
});

describe('CashflowMasterService ghi danh mục', () => {
  it('tạo tài khoản kèm số dư đầu kỳ trong một transaction; không trả quan hệ', async () => {
    const { svc, saved } = setup();
    const out = await svc.create('BANK', {
      branchId: 'b1',
      bankCode: 'TCB',
      bankName: 'TCB',
      accountNumber: '1',
      accountName: 'TCB - 1',
      accountingAccountId: 'acc',
      openingBalance: 500,
      periodDate: '2026-01-01',
    });
    expect(saved[0]).toMatchObject({
      target: ErpBankAccount,
      row: { accountNumber: '1' },
    });
    expect(saved[0].row).not.toHaveProperty('openingBalance');
    expect(saved[1]).toMatchObject({
      target: ErpBankAccountBalance,
      row: { bankAccountId: 'new-id', openingBalance: 500 },
    });
    expect(out).not.toHaveProperty('branch');
  });

  it('sửa: cập nhật số dư của kỳ đã có thay vì tạo mới', async () => {
    const balance = { id: 'bal-1', openingBalance: 1 };
    const { svc, saved } = setup({
      found: { id: 'cb', name: 'Quỹ', isDeleted: false },
      balance,
    });
    await svc.update('BANK', 'cb', {
      accountingAccountId: 'x',
      periodDate: '2026-02-01',
      openingBalance: 9,
    });
    expect(saved[1].row).toMatchObject({ id: 'bal-1', openingBalance: 9 });
  });

  it('xóa mềm; không có thì 404', async () => {
    const a = setup({ found: { id: 'cb', isDeleted: false } });
    await expect(a.svc.remove('CASH', 'cb')).resolves.toEqual({
      success: true,
      id: 'cb',
    });
    expect(a.saved[0]).toMatchObject({
      target: ErpCashBook,
      row: { isDeleted: true },
    });
    await expect(setup().svc.remove('CASH', 'x')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
