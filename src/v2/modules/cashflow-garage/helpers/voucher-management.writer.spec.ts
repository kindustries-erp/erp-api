import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import type { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';
import { writeVoucherManagement } from './voucher-management.writer';

const LINE = {
  id: 'm1',
  voucher_code: 'BNK-1',
  source_type: 'BANK',
  voucher_type: 'RECEIPT',
  amount: 1000,
  branch_id: null,
  branch_ids: [],
  used_by_others: 0,
};

function setup(
  voucher: Partial<CashflowVoucherGarage> = {},
  line: object | null = {},
) {
  const query = jest.fn().mockResolvedValue(line ? [{ ...LINE, ...line }] : []);
  const update = jest.fn().mockResolvedValue(undefined);
  const manager = {
    query,
    getRepository: () => ({ update }),
  } as unknown as EntityManager;
  const v = {
    id: 'g1',
    voucherType: 'RECEIPT',
    status: 'PAID',
    amount: '600.00',
    cashflowManagementId: null,
    ...voucher,
  } as CashflowVoucherGarage;
  const run = (
    next: string | null | undefined,
    before?: { amount: number; voucherType: string },
  ) => writeVoucherManagement(manager, v, next, undefined, before);
  return { v, run, query, update };
}

describe('writeVoucherManagement', () => {
  it('không gửi và phiếu chưa gắn: không làm gì', async () => {
    const { run, query, update } = setup();
    await run(undefined);
    expect(query).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('gắn mới và đổi sang dòng khác', async () => {
    for (const current of [null, 'm0']) {
      const { v, run, update } = setup({ cashflowManagementId: current });
      await run('m1');
      expect(v.cashflowManagementId).toBe('m1');
      expect(update).toHaveBeenCalledWith(
        { id: 'g1' },
        { cashflowManagementId: 'm1' },
      );
    }
  });

  it('null: bỏ gắn', async () => {
    const { v, run, query } = setup({ cashflowManagementId: 'm1' });
    await run(null);
    expect(v.cashflowManagementId).toBeNull();
    expect(query).not.toHaveBeenCalled();
  });

  it('chặn: không đủ tiền, ngược chiều, dòng không tồn tại', async () => {
    const poor = setup({}, { used_by_others: 500 });
    await expect(poor.run('m1')).rejects.toBeInstanceOf(BadRequestException);
    expect(poor.update).not.toHaveBeenCalled();
    await expect(
      setup({ voucherType: 'PAYMENT' }).run('m1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(setup({}, null).run('m1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('đang gắn: tăng tiền hoặc đổi loại thì kiểm lại, sửa ô khác hay giảm tiền thì không', async () => {
    const linked = { cashflowManagementId: 'm1' };
    const before = { amount: 600, voucherType: 'RECEIPT' };
    const over = { used_by_others: 900 };
    const same = setup(linked, over);
    await same.run(undefined, before);
    expect(same.query).not.toHaveBeenCalled();
    await setup({ ...linked, amount: 500 as never }, over).run(
      undefined,
      before,
    );
    await expect(
      setup({ ...linked, amount: 601 as never }, over).run(undefined, before),
    ).rejects.toThrow(/vượt số tiền/);
    await expect(
      setup({ ...linked, voucherType: 'PAYMENT' }).run(undefined, before),
    ).rejects.not.toBeInstanceOf(ConflictException);
  });

  it('dòng đang gắn đã bị xóa: vẫn sửa được số tiền', async () => {
    const { run, update } = setup({ cashflowManagementId: 'm1' }, null);
    await run(undefined, { amount: 1, voucherType: 'RECEIPT' });
    expect(update).not.toHaveBeenCalled();
  });
});
