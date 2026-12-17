import type { EntityManager } from 'typeorm';

import { LOCK_FINANCE_INVOICES_SQL } from '../helpers/finance-invoice-link.sql';
import {
  FinanceInvoiceLinkAdapter,
  invoiceLinkBlockedReason,
} from './finance-invoice-link.adapter';

const row = (over: Record<string, unknown> = {}) => ({
  id: 'i1',
  code: 'C26TAA/123',
  cash_direction: 'IN',
  amount: '1500000.5',
  issue_date: '2026-12-01',
  tax_invoice_status: 1,
  partner_id: 'p1',
  ...over,
});

describe('invoiceLinkBlockedReason', () => {
  it.each([null, 1, 2, 3, 5])('trạng thái %s: cho link', (s) => {
    expect(invoiceLinkBlockedReason(s)).toBeNull();
  });

  it('chặn HĐ bị thay thế (4) và bị hủy (6)', () => {
    expect(invoiceLinkBlockedReason(4)).toMatch(/thay thế/);
    expect(invoiceLinkBlockedReason(6)).toMatch(/hủy/);
  });
});

describe('FinanceInvoiceLinkAdapter', () => {
  const adapter = new FinanceInvoiceLinkAdapter();

  it('khóa theo id bằng SQL tham số hóa và map sang đích link', async () => {
    const query = jest
      .fn()
      .mockResolvedValue([
        row(),
        row({ id: 'i2', code: null, tax_invoice_status: 6, partner_id: null }),
      ]);
    const out = await adapter.lockTargets(
      { query } as unknown as EntityManager,
      ['i1', 'i2'],
    );
    expect(query).toHaveBeenCalledWith(LOCK_FINANCE_INVOICES_SQL, [
      ['i1', 'i2'],
    ]);
    expect(out[0]).toEqual({
      id: 'i1',
      code: 'C26TAA/123',
      direction: 'IN',
      amount: 1500000.5,
      issueDate: '2026-12-01',
      partnerId: 'p1',
      blockedReason: null,
    });
    expect(out[1].code).toBe('i2');
    expect(out[1].blockedReason).toMatch(/hủy/);
  });

  it('danh sách rỗng: không truy vấn', async () => {
    const query = jest.fn();
    await expect(
      adapter.lockTargets({ query } as unknown as EntityManager, []),
    ).resolves.toEqual([]);
    expect(query).not.toHaveBeenCalled();
  });

  it('SQL chỉ đọc hóa đơn còn hiệu lực và khóa FOR SHARE', () => {
    expect(LOCK_FINANCE_INVOICES_SQL).toMatch(/is_deleted = false/);
    expect(LOCK_FINANCE_INVOICES_SQL).toMatch(/FOR SHARE OF i/);
    expect(LOCK_FINANCE_INVOICES_SQL).not.toMatch(/\b(UPDATE|INSERT|DELETE)\b/);
  });
});
