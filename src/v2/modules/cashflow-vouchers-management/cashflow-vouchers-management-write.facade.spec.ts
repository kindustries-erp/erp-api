import { ForbiddenException } from '@nestjs/common';

import { ErpAction } from '@/v2/core/rbac-core';

import { CashflowVouchersManagementWriteFacade } from './cashflow-vouchers-management-write.facade';
import type { CashflowImportService } from './services/cashflow-import.service';
import type { CashflowManagementCommandService } from './services/cashflow-management-command.service';
import type { CashflowManagementQueryService } from './services/cashflow-management-query.service';
import type { CashflowPartnerJournalService } from './services/cashflow-partner-journal.service';
import type { CashflowPostingService } from './services/cashflow-posting.service';
import type { CashflowSourceAccessService } from './services/cashflow-source-access.service';

const ROW = {
  id: 'r1',
  sourceType: 'CASH',
  voucherCode: 'CSH-20261201-0001',
  voucherType: 'RECEIPT',
  status: 'PAID',
  transDate: '2026-12-01',
  amount: '10.00',
  branchIds: [],
  creditAmount: '10',
  debitAmount: '0',
};

function setup(allowed = true) {
  const commands = {
    createManual: jest.fn().mockResolvedValue(ROW),
    update: jest.fn().mockResolvedValue(ROW),
  };
  const imports = {
    import: jest.fn().mockResolvedValue({ count: 1 }),
    rollbackBatch: jest
      .fn()
      .mockResolvedValue({ success: true, rolledBackCount: 3 }),
  };
  const posting = {
    getPosting: jest.fn().mockResolvedValue('p'),
    post: jest.fn().mockResolvedValue('posted'),
    unpost: jest.fn().mockResolvedValue('unposted'),
  };
  const query = {
    sourceTypeOf: jest.fn().mockResolvedValue('CASH'),
    sourceTypeOfBatch: jest.fn().mockResolvedValue('BANK'),
  };
  const access = {
    assertSource: jest.fn(() =>
      allowed ? Promise.resolve() : Promise.reject(new ForbiddenException()),
    ),
  };
  const journals = { refresh: jest.fn() };
  const facade = new CashflowVouchersManagementWriteFacade(
    commands as unknown as CashflowManagementCommandService,
    imports as unknown as CashflowImportService,
    posting as unknown as CashflowPostingService,
    query as unknown as CashflowManagementQueryService,
    access as unknown as CashflowSourceAccessService,
    journals as unknown as CashflowPartnerJournalService,
  );
  return { facade, commands, imports, posting, query, access, journals };
}

const caller = { userId: 'u1', branchId: 'b1' };

describe('CashflowVouchersManagementWriteFacade', () => {
  it('tạo tay: kiểm quyền CREATE theo nguồn của DTO, trả row đã map (không trả entity)', async () => {
    const { facade, access, commands } = setup();
    const out = await facade.createManual(caller, {
      sourceType: 'CASH',
    } as never);
    expect(access.assertSource).toHaveBeenCalledWith(
      'u1',
      'CASH',
      ErpAction.CREATE,
    );
    expect(commands.createManual).toHaveBeenCalledWith(
      { sourceType: 'CASH' },
      'u1',
    );
    expect(out).toMatchObject({ id: 'r1', voucherCode: 'CSH-20261201-0001' });
  });

  it.each([
    [
      'update',
      (f: CashflowVouchersManagementWriteFacade) => f.update(caller, 'r1', {}),
      ErpAction.UPDATE,
    ],
    [
      'getPosting',
      (f: CashflowVouchersManagementWriteFacade) => f.getPosting(caller, 'r1'),
      ErpAction.READ,
    ],
    [
      'post',
      (f: CashflowVouchersManagementWriteFacade) =>
        f.post(caller, 'r1', { lines: [] }),
      ErpAction.UPDATE,
    ],
    [
      'unpost',
      (f: CashflowVouchersManagementWriteFacade) => f.unpost(caller, 'r1'),
      ErpAction.UPDATE,
    ],
  ])(
    '%s: tra nguồn của dòng trong phạm vi chi nhánh rồi kiểm quyền',
    async (_n, run, action) => {
      const { facade, access, query } = setup();
      await run(facade);
      expect(query.sourceTypeOf).toHaveBeenCalledWith('r1', 'b1');
      expect(access.assertSource).toHaveBeenCalledWith('u1', 'CASH', action);
    },
  );

  it('không có quyền thì không chạy lệnh', async () => {
    const { facade, posting, commands } = setup(false);
    await expect(
      facade.post(caller, 'r1', { lines: [] }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      facade.createManual(caller, { sourceType: 'BANK' } as never),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(posting.post).not.toHaveBeenCalled();
    expect(commands.createManual).not.toHaveBeenCalled();
  });

  it('import: nguồn theo cashBookId/bankAccountId, chi nhánh mặc định lấy header', async () => {
    const { facade, access, imports } = setup();
    await facade.import(caller, [], { cashBookId: 'cb' });
    expect(access.assertSource).toHaveBeenCalledWith(
      'u1',
      'CASH',
      ErpAction.CREATE,
    );
    expect(imports.import).toHaveBeenCalledWith(
      [],
      { cashBookId: 'cb', branchId: 'b1' },
      'u1',
    );
  });

  it('rollback lô: kiểm DELETE theo nguồn của lô, rollback trong phạm vi chi nhánh', async () => {
    const { facade, access, imports } = setup();
    await expect(facade.rollbackBatch(caller, 'batch')).resolves.toMatchObject({
      rolledBackCount: 3,
    });
    expect(access.assertSource).toHaveBeenCalledWith(
      'u1',
      'BANK',
      ErpAction.DELETE,
    );
    expect(imports.rollbackBatch).toHaveBeenCalledWith('batch', 'b1');
  });

  it('đổi đối tượng thì làm mới bút toán, sửa trường khác thì không', async () => {
    const { facade, journals } = setup();
    await facade.update(caller, 'r1', { note: 'a' });
    expect(journals.refresh).not.toHaveBeenCalled();
    await facade.update(caller, 'r1', { partnerId: 'p1' });
    expect(journals.refresh).toHaveBeenCalledWith(['r1']);
  });
});
