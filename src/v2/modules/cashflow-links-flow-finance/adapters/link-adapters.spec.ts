import type { EntityManager } from 'typeorm';

import {
  ACTIVE_INVOICE_LINKS_SQL,
  INSERT_INVOICE_LINKS_SQL,
  LOCK_MANAGEMENT_VOUCHERS_SQL,
  READ_MANAGEMENT_VOUCHERS_SQL,
  REMOVE_INVOICE_LINK_SQL,
} from '../helpers/finance-invoice-link.sql';
import { CashflowInvoiceLinkStoreAdapter } from './cashflow-invoice-link-store.adapter';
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

describe('CashflowInvoiceLinkStoreAdapter', () => {
  const store = new CashflowInvoiceLinkStoreAdapter();
  const pairs = [
    { voucherId: 'v1', targetId: 'i1' },
    { voucherId: 'v1', targetId: 'i2' },
  ];

  it('findActive truyền hai mảng song song', async () => {
    const query = jest
      .fn()
      .mockResolvedValue([{ voucher_id: 'v1', target_id: 'i2' }]);
    await expect(store.findActive(mgr(query), pairs)).resolves.toEqual([
      { voucherId: 'v1', targetId: 'i2' },
    ]);
    expect(query).toHaveBeenCalledWith(ACTIVE_INVOICE_LINKS_SQL, [
      ['v1', 'v1'],
      ['i1', 'i2'],
    ]);
  });

  it('insert chuẩn hóa nguồn và ghi chú; chỉ ghi bảng link', async () => {
    const query = jest.fn().mockResolvedValue([]);
    await store.insert(mgr(query), pairs, {
      actorId: 'u1',
      branchId: null,
      note: '  ',
      source: 'HACK',
    });
    expect(query).toHaveBeenCalledWith(INSERT_INVOICE_LINKS_SQL, [
      ['v1', 'v1'],
      ['i1', 'i2'],
      'MANUAL',
      null,
      'u1',
    ]);
    expect(INSERT_INVOICE_LINKS_SQL).toMatch(
      /INSERT INTO cashflow_invoice_links/,
    );
    expect(INSERT_INVOICE_LINKS_SQL).not.toMatch(/netoff|journal/i);
  });

  it('remove: có dòng trả true, không có trả false', async () => {
    const meta = { actorId: 'u1', branchId: null };
    const hit = jest.fn().mockResolvedValue([[{ id: 'l1' }], 1]);
    await expect(store.remove(mgr(hit), pairs[0], meta)).resolves.toBe(true);
    expect(hit).toHaveBeenCalledWith(REMOVE_INVOICE_LINK_SQL, [
      'v1',
      'i1',
      'u1',
    ]);
    const miss = jest.fn().mockResolvedValue([[], 0]);
    await expect(store.remove(mgr(miss), pairs[0], meta)).resolves.toBe(false);
    expect(REMOVE_INVOICE_LINK_SQL).toMatch(/SET is_deleted = true/);
  });
});
