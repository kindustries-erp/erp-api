import { ForbiddenException } from '@nestjs/common';

import type { FlowEventBus } from '@/v2/core/platform/flow-events';
import { ErpAction } from '@/v2/core/platform/rbac';

import { CashflowVouchersManagementWriteFacade } from './cashflow-vouchers-management-write.facade';
import type { CashflowManagementCommandService } from './services/cashflow-management-command.service';
import type { CashflowManagementQueryService } from './services/cashflow-management-query.service';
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
  const posting = {
    getPosting: jest.fn().mockResolvedValue('p'),
    post: jest.fn().mockResolvedValue('posted'),
    unpost: jest.fn().mockResolvedValue('unposted'),
  };
  const query = {
    sourceTypeOf: jest.fn().mockResolvedValue('CASH'),
  };
  const access = {
    assertSource: jest.fn(() =>
      allowed ? Promise.resolve() : Promise.reject(new ForbiddenException()),
    ),
  };
  const bus = { publish: jest.fn() };
  const balances = {
    assertOwnerInBranch: jest.fn().mockResolvedValue(undefined),
  };
  const facade = new CashflowVouchersManagementWriteFacade(
    commands as unknown as CashflowManagementCommandService,
    posting as unknown as CashflowPostingService,
    query as unknown as CashflowManagementQueryService,
    access as unknown as CashflowSourceAccessService,
    bus as unknown as FlowEventBus,
    balances as never,
  );
  return { facade, commands, posting, query, access, bus, balances };
}

const caller = { userId: 'u1', branchId: 'b1' };

describe('CashflowVouchersManagementWriteFacade', () => {
  it('khóa chi nhánh: tài khoản chi nhánh khác bị chặn, dòng chưa chọn chi nhánh nhận chi nhánh đang khóa', async () => {
    const { facade, commands, balances } = setup();
    const strict = { ...caller, strictBranchId: 'b-dt' };
    await facade.createManual(strict, {
      sourceType: 'BANK',
      bankAccountId: 'acc-dt',
    } as never);
    expect(balances.assertOwnerInBranch).toHaveBeenCalledWith(
      'BANK',
      'acc-dt',
      'b-dt',
    );
    expect(commands.createManual).toHaveBeenCalledWith(
      { sourceType: 'BANK', bankAccountId: 'acc-dt', branchIds: ['b-dt'] },
      'u1',
    );

    balances.assertOwnerInBranch.mockRejectedValueOnce(
      new ForbiddenException(),
    );
    commands.createManual.mockClear();
    await expect(
      facade.createManual(strict, {
        sourceType: 'BANK',
        bankAccountId: 'acc-pq',
      } as never),
    ).rejects.toThrow(ForbiddenException);
    expect(commands.createManual).not.toHaveBeenCalled();
  });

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

  it('sửa dòng tiền thì báo chứng từ đã đổi', async () => {
    const { facade, bus } = setup();
    await facade.update(caller, 'r1', { cashflowPurpose: 'TAX_VAT' });
    expect(bus.publish).toHaveBeenCalledWith([
      {
        type: 'DOCUMENT_CHANGED',
        scope: 'CASHFLOW',
        ids: ['r1'],
        actorId: 'u1',
      },
    ]);
  });
});
