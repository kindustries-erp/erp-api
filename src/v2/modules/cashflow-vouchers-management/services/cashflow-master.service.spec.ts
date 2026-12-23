import { BadRequestException, NotFoundException } from '@nestjs/common';

import { BranchManagement } from '@/v2/modules/branches-management/entities/branch-management.entity';
import { ChartOfAccount } from '@/v2/modules/chart-of-accounts-management';
import type { DataSource } from 'typeorm';

import { masterBalancesSql } from '../helpers/cashflow-master.sql';
import {
  FinanceBankAccount,
  FinanceBankAccountBalance,
  FinanceCashBook,
} from '../entities/finance-masters';
import { CashflowMasterService } from './cashflow-master.service';

function setup(
  opts: {
    rows?: unknown[];
    found?: Record<string, unknown> | null;
    balance?: Record<string, unknown> | null;
    account?: object | null;
    branch?: object | null;
  } = {},
) {
  const saved: { target: unknown; row: Record<string, unknown> }[] = [];
  const repoFor = (target: unknown) => ({
    create: jest.fn((x: Record<string, unknown>) => ({ ...x })),
    save: jest.fn((row: Record<string, unknown>) => {
      saved.push({ target, row });
      return Promise.resolve({ id: row.id ?? 'new-id', ...row });
    }),
    findOne: jest.fn(() => {
      if (target === ChartOfAccount) {
        return Promise.resolve(opts.account === undefined ? {} : opts.account);
      }
      if (target === BranchManagement) {
        return Promise.resolve(opts.branch === undefined ? {} : opts.branch);
      }
      return Promise.resolve(
        target === FinanceBankAccountBalance
          ? (opts.balance ?? null)
          : (opts.found ?? null),
      );
    }),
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
      // Lần import gần nhất: theo lô chưa hoàn tác, không tính dòng nhập tay.
      expect(sql).toMatch(
        /finance_import_batches i[\s\S]*rolled_back_at IS NULL/,
      );
      expect(sql).toContain("m.source <> 'MANUAL'");
    }
    expect(masterBalancesSql('CASH')).toContain('finance_cash_book_balances');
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
      target: FinanceBankAccount,
      row: { accountNumber: '1' },
    });
    expect(saved[0].row).not.toHaveProperty('openingBalance');
    expect(saved[1]).toMatchObject({
      target: FinanceBankAccountBalance,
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

  it('không gán được tài khoản kế toán đã xóa hoặc chi nhánh không tồn tại', async () => {
    const book = { branchId: 'b', name: 'Quỹ', accountingAccountId: 'acc' };
    await expect(
      setup({ account: null }).svc.create('CASH', book as never),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      setup({ branch: null }).svc.create('CASH', book as never),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('giữ nguyên tài khoản cũ thì không kiểm lại', async () => {
    const { svc, saved } = setup({
      found: {
        id: 'cb',
        branchId: 'b',
        accountingAccountId: 'gone',
        isDeleted: false,
      },
      account: null,
      branch: null,
    });
    await svc.update('CASH', 'cb', {
      branchId: 'b',
      accountingAccountId: 'gone',
      name: 'Đổi tên',
    } as never);
    expect(saved[0].row).toMatchObject({ name: 'Đổi tên' });
  });

  it('xóa mềm; không có thì 404', async () => {
    const a = setup({ found: { id: 'cb', isDeleted: false } });
    await expect(a.svc.remove('CASH', 'cb')).resolves.toEqual({
      success: true,
      id: 'cb',
    });
    expect(a.saved[0]).toMatchObject({
      target: FinanceCashBook,
      row: { isDeleted: true },
    });
    await expect(setup().svc.remove('CASH', 'x')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('CashflowMasterService TK con theo chi nhánh và Loại sổ', () => {
  const child = {
    id: 'c-021',
    accountCode: '11211021',
    baseAccountId: 'base-11211',
    branchId: 'b-dt',
    invoiceFlag: 1,
  };
  const bank = {
    branchId: 'b-dt',
    bankCode: 'TCB',
    bankName: 'TCB',
    accountNumber: '1',
    accountName: 'TCB - 1',
    accountingAccountId: 'c-021',
  };

  it('chọn đúng TK con của chi nhánh và sổ tài chính thì lưu TK gốc', async () => {
    const { svc, saved } = setup({ account: child });
    await svc.create('BANK', bank);
    expect(saved[0].row).toMatchObject({ accountingAccountId: 'base-11211' });
  });

  it('TK con của chi nhánh khác bị chặn', async () => {
    const { svc } = setup({ account: { ...child, branchId: 'b-pq' } });
    await expect(svc.create('BANK', bank)).rejects.toThrow('11211021');
  });

  it('TK con Y=1 với Sổ quản trị bị chặn; TK con Y=0 thì được', async () => {
    await expect(
      setup({ account: child }).svc.create('BANK', {
        ...bank,
        bookType: 'MANAGEMENT',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    const ok = setup({ account: { ...child, invoiceFlag: 0 } });
    await ok.svc.create('BANK', { ...bank, bookType: 'MANAGEMENT' });
    expect(ok.saved[0].row).toMatchObject({
      accountingAccountId: 'base-11211',
      bookType: 'MANAGEMENT',
    });
  });

  it('sửa: kiểm theo chi nhánh và Loại sổ đang lưu khi không gửi lại', async () => {
    const { svc, saved } = setup({
      found: {
        id: 'cb',
        branchId: 'b-dt',
        bookType: 'MANAGEMENT',
        accountingAccountId: 'base-1111',
        isDeleted: false,
      },
      account: { ...child, invoiceFlag: 0 },
    });
    await svc.update('CASH', 'cb', { accountingAccountId: 'c-021' });
    expect(saved[0].row).toMatchObject({ accountingAccountId: 'base-11211' });
  });

  it('TK gốc (không có baseAccountId) giữ nguyên', async () => {
    const { svc, saved } = setup({ account: { id: 'base-11211' } });
    await svc.create('BANK', { ...bank, accountingAccountId: 'base-11211' });
    expect(saved[0].row).toMatchObject({ accountingAccountId: 'base-11211' });
  });
});
