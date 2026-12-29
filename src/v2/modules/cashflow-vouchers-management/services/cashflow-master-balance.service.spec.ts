import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { DataSource } from 'typeorm';

import { CashflowMasterBalanceService } from './cashflow-master-balance.service';

function setup(
  found: Record<string, unknown> | null = null,
  rows: unknown[] = [],
) {
  const repo = {
    find: jest
      .fn()
      .mockResolvedValue([
        { id: 'b1', bankAccount: {}, isDeleted: false, openingBalance: 1 },
      ]),
    findOne: jest.fn().mockResolvedValue(found),
    create: jest.fn((x: Record<string, unknown>) => ({ ...x })),
    save: jest.fn((x: Record<string, unknown>) =>
      Promise.resolve({ id: 'new', ...x }),
    ),
  };
  const dataSource = {
    getRepository: jest.fn(() => repo),
    query: jest.fn().mockResolvedValue(rows),
  };
  return {
    svc: new CashflowMasterBalanceService(dataSource as unknown as DataSource),
    repo,
    dataSource,
  };
}

describe('CashflowMasterBalanceService', () => {
  it('khóa chi nhánh: tài khoản phải thuộc chi nhánh đó, không khóa thì không truy vấn', async () => {
    const { svc, dataSource } = setup({ id: 'bal', cashBookId: 'cb' }, [
      { branchId: 'b-dt' },
    ]);
    await svc.assertOwnerInBranch('BANK', 'acc', undefined);
    expect(dataSource.query).not.toHaveBeenCalled();
    await expect(
      svc.assertOwnerInBranch('BANK', 'acc', 'b-dt'),
    ).resolves.toBeUndefined();
    expect(dataSource.query.mock.calls[0][0]).toContain(
      'finance_bank_accounts',
    );
    await expect(
      svc.assertOwnerInBranch('BANK', 'acc', 'b-pq'),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      svc.assertOwnerInBranch('CASH', undefined, 'b-dt'),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      svc.assertBalanceInBranch('CASH', 'bal', 'b-dt'),
    ).resolves.toBeUndefined();
    expect(dataSource.query).toHaveBeenLastCalledWith(
      expect.stringContaining('finance_cash_books'),
      ['cb'],
    );
  });

  it('liệt kê số dư theo chủ sở hữu, bỏ quan hệ và cờ xóa', async () => {
    const { svc, repo } = setup();
    await expect(svc.listBalances('BANK', 'acc')).resolves.toEqual([
      { id: 'b1', openingBalance: 1 },
    ]);
    expect(repo.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { bankAccountId: 'acc', isDeleted: false },
      }),
    );
  });

  it('sửa / xóa mềm số dư; không có thì 404', async () => {
    const { svc, repo } = setup({
      id: 'b1',
      isDeleted: false,
      openingBalance: 1,
    });
    await svc.updateBalance('CASH', 'b1', { openingBalance: 5 });
    expect(repo.save).toHaveBeenLastCalledWith(
      expect.objectContaining({ openingBalance: 5 }),
    );
    await svc.removeBalance('CASH', 'b1');
    expect(repo.save).toHaveBeenLastCalledWith(
      expect.objectContaining({ isDeleted: true }),
    );
    await expect(
      setup().svc.updateBalance('BANK', 'x', {}),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('file sao kê: phân trang v2, bỏ cột đếm', async () => {
    const { svc, dataSource } = setup(null, [
      { id: 'f1', fileName: 'a.xlsx', __total: 41 },
    ]);
    const res = await svc.listStatementFiles({
      page: 3,
      pageSize: 20,
      bankAccountId: 'acc',
    });
    expect(res.items).toEqual([{ id: 'f1', fileName: 'a.xlsx' }]);
    expect(res.pagination).toMatchObject({ page: 3, pageSize: 20, total: 41 });
    expect(dataSource.query).toHaveBeenCalledWith(expect.any(String), [
      null,
      'acc',
      null,
      20,
      40,
    ]);
  });

  it('tạo file sao kê cần đúng một tài khoản hoặc sổ quỹ', async () => {
    const { svc } = setup();
    await expect(
      svc.createStatementFile({ fileId: 'f' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      svc.createStatementFile({
        fileId: 'f',
        bankAccountId: 'a',
        cashBookId: 'c',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      svc.createStatementFile({ fileId: 'f', cashBookId: 'c' }),
    ).resolves.toMatchObject({ fileId: 'f' });
  });
});
