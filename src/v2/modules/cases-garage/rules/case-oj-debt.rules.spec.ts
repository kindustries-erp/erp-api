import {
  findOjInvoicedCaseIds,
  isOjClassification,
  nextOjExcludeFromDebt,
  ojHasInvoiceOf,
  resolveOjExcludeFromDebt,
} from './case-oj-debt.rules';

const mgr = (rows: unknown[]) => ({ query: jest.fn().mockResolvedValue(rows) });

describe('case-oj-debt.rules', () => {
  it('nhận diện OJ', () => {
    expect(isOjClassification('OJ')).toBe(true);
    expect(isOjClassification('OJ_NGOAI')).toBe(true);
    expect(isOjClassification('SUA_CHUA')).toBe(false);
  });

  it('SQL đọc bảng V2, không đụng bảng V1', async () => {
    const m = mgr([{ id: 'c1' }]);
    const ids = await findOjInvoicedCaseIds(m, [
      { id: 'c1', classification: 'OJ' },
      { id: 'c2', classification: 'SUA_CHUA' },
    ]);
    const sql = m.query.mock.calls[0][0] as string;
    expect(sql).toContain('case_invoice_links_garage');
    expect(sql).toContain('finance_invoices');
    expect(sql).not.toMatch(/erp_invoices|kgara_case_linked_invoice/);
    expect(m.query.mock.calls[0][1]).toEqual([['c1']]);
    expect([...ids]).toEqual(['c1']);
    expect(ojHasInvoiceOf({ id: 'c1', classification: 'OJ' }, ids)).toBe(true);
    expect(
      ojHasInvoiceOf({ id: 'c2', classification: 'KHAC' }, ids),
    ).toBeNull();
  });

  it('không có phiếu OJ thì không truy vấn', async () => {
    const m = mgr([]);
    await findOjInvoicedCaseIds(m, [{ id: 'c2', classification: 'KHAC' }]);
    expect(m.query).not.toHaveBeenCalled();
  });

  it('resolve: có hóa đơn OUT thì không loại khỏi công nợ', async () => {
    expect(await resolveOjExcludeFromDebt(mgr([{ has: true }]), 'c1')).toBe(
      false,
    );
    expect(await resolveOjExcludeFromDebt(mgr([{ has: false }]), 'c1')).toBe(
      true,
    );
    expect(await resolveOjExcludeFromDebt(mgr([]), null)).toBe(true);
  });

  it('next: null khi không phải OJ hoặc cờ không đổi, ngược lại trả cờ mới', async () => {
    const base = { id: 'c1', classification: 'OJ', excludeFromDebt: true };
    expect(await nextOjExcludeFromDebt(mgr([{ has: false }]), base)).toBeNull();
    expect(await nextOjExcludeFromDebt(mgr([{ has: true }]), base)).toBe(false);
    expect(
      await nextOjExcludeFromDebt(mgr([{ has: true }]), {
        ...base,
        classification: 'KHAC',
      }),
    ).toBeNull();
  });
});
