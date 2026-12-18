import type { EntityManager } from 'typeorm';

import {
  ACTIVE_INVOICE_LINKS_SQL,
  INSERT_INVOICE_LINKS_SQL,
  REMOVE_INVOICE_LINK_SQL,
} from '../helpers/finance-invoice-link.sql';
import { CashflowInvoiceLinkStoreAdapter } from './cashflow-invoice-link-store.adapter';

const mgr = (query: jest.Mock) => ({ query }) as unknown as EntityManager;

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
