import type { EntityManager } from 'typeorm';

import {
  LOCK_MANAGEMENT_VOUCHERS_SQL,
  READ_MANAGEMENT_VOUCHERS_SQL,
} from '../helpers/management-voucher-link.sql';
import { ManagementVoucherLinkAdapter } from './management-voucher-link.adapter';

const mgr = (query: jest.Mock) => ({ query }) as unknown as EntityManager;

describe('ManagementVoucherLinkAdapter', () => {
  const adapter = new ManagementVoucherLinkAdapter();
  const row = {
    id: 'v1',
    voucher_code: 'BNK-20261210-0001',
    source_type: 'BANK',
    description: 'TT HD 123',
    direction: 'IN',
    amount: '1000.5',
    trans_date: '2026-12-10',
    partner_id: null,
    branch_ids: null,
  };

  it('khóa FOR UPDATE theo id và chi nhánh, map sang dòng tiền link', async () => {
    const query = jest.fn().mockResolvedValue([row]);
    const out = await adapter.lockVouchers(mgr(query), ['v1'], 'b1');
    expect(query).toHaveBeenCalledWith(LOCK_MANAGEMENT_VOUCHERS_SQL, [
      ['v1'],
      'b1',
    ]);
    expect(out[0]).toEqual({
      id: 'v1',
      voucherCode: 'BNK-20261210-0001',
      sourceType: 'BANK',
      description: 'TT HD 123',
      direction: 'IN',
      amount: 1000.5,
      transDate: '2026-12-10',
      partnerId: null,
      branchIds: [],
    });
  });

  it('đọc không khóa; id rỗng thì không truy vấn', async () => {
    const query = jest.fn().mockResolvedValue([]);
    await adapter.readVouchers(mgr(query), ['v1'], null);
    expect(query).toHaveBeenCalledWith(READ_MANAGEMENT_VOUCHERS_SQL, [
      ['v1'],
      null,
    ]);
    expect(READ_MANAGEMENT_VOUCHERS_SQL).not.toMatch(/FOR UPDATE/);
    query.mockClear();
    await expect(adapter.lockVouchers(mgr(query), [], null)).resolves.toEqual(
      [],
    );
    expect(query).not.toHaveBeenCalled();
  });
});
