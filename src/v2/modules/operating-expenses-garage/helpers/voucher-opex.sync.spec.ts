import type { EntityManager } from 'typeorm';

import { OpexSource } from '../entities/operating-expense-garage.enums';
import {
  OpexSourceVoucher,
  syncOpexFromGarageVoucher,
} from './voucher-opex.sync';

function fakeManager(rows: Array<Record<string, unknown>> = []) {
  const save = jest.fn((row: Record<string, unknown>) => Promise.resolve(row));
  const find = jest.fn().mockResolvedValue(rows);
  const manager = {
    getRepository: () => ({ find, save }),
  } as unknown as EntityManager;
  return { manager, save, find };
}

const voucher = (over: Partial<OpexSourceVoucher> = {}): OpexSourceVoucher => ({
  id: 'v1',
  voucherCode: 'PC-1',
  voucherType: 'PAYMENT',
  status: 'PAID',
  paymentContent: '4. HHBH',
  amount: '250000.00',
  transDate: '2026-12-16',
  branchId: 'B1',
  createdBy: 'u1',
  ...over,
});

describe('syncOpexFromGarageVoucher', () => {
  it('phiếu chi nhóm chi phí trực tiếp đã chi: tạo dòng NATIVE theo kỳ của phiếu', async () => {
    const { manager, save, find } = fakeManager();
    await syncOpexFromGarageVoucher(manager, voucher(), 'u2');

    expect(find).toHaveBeenCalledWith({
      where: { sourceCashflowVoucherId: 'v1', isDeleted: false },
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0]).toMatchObject({
      periodYear: 2026,
      periodMonth: 12,
      periodStart: '2026-12-01',
      categoryKey: 'HHBH',
      amount: '250000.00',
      ojAmount: '0.00',
      source: OpexSource.NATIVE,
      sourceCashflowVoucherId: 'v1',
      branchIds: ['B1'],
      createdBy: 'u1',
      updatedBy: 'u2',
    });
  });

  it('dòng từng chiếu từ V1 được cập nhật tại chỗ, giữ id, OJ; dòng thừa xóa mềm', async () => {
    const { manager, save } = fakeManager([
      { id: 'o1', source: OpexSource.KGARA_V1, ojAmount: '10.00' },
      { id: 'o2', source: OpexSource.KGARA_V1 },
    ]);
    await syncOpexFromGarageVoucher(manager, voucher({ amount: 90 }));

    expect(save.mock.calls[0][0]).toMatchObject({ id: 'o2', isDeleted: true });
    expect(save.mock.calls[1][0]).toMatchObject({
      id: 'o1',
      ojAmount: '10.00',
      amount: '90.00',
      source: OpexSource.NATIVE,
    });
  });

  it.each([
    ['hủy', { status: 'CANCELLED' }],
    ['chờ duyệt', { status: 'PENDING' }],
    ['đổi sang nội dung khác', { paymentContent: '9. Phụ tùng / vật tư' }],
    ['phiếu thu', { voucherType: 'RECEIPT' as const }],
  ])('phiếu %s: xóa mềm dòng cũ, không tạo dòng mới', async (_name, over) => {
    const { manager, save } = fakeManager([{ id: 'o1' }]);
    await syncOpexFromGarageVoucher(manager, voucher(over));

    expect(save.mock.calls).toEqual([
      [{ id: 'o1', isDeleted: true, updatedBy: null }],
    ]);
  });
});
