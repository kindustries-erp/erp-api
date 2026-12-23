import type { EntityManager } from 'typeorm';
import type { PostingRuleReaderService } from '@/v2/modules/posting-rules-finance/services/posting-rule-reader.service';
import { CashflowPostingSourceAdapter } from './cashflow-posting-source.adapter';

const row = {
  id: 'v1',
  source_type: 'BANK',
  voucher_type: 'RECEIPT',
  voucher_code: 'BC-1',
  trans_date: '2026-12-02',
  amount: '100',
  branch_ids: [],
  branch_id: null,
};

const setup = (netted: object[], patch: object = {}) => {
  const query = jest
    .fn()
    .mockResolvedValueOnce([{ ...row, ...patch }])
    .mockResolvedValueOnce(netted);
  const rules = {
    defaults: jest
      .fn()
      .mockResolvedValue({ receivableId: 'r131', payableId: 'p331' }),
  };
  return {
    query,
    manager: { query } as unknown as EntityManager,
    adapter: new CashflowPostingSourceAdapter(
      rules as unknown as PostingRuleReaderService,
    ),
  };
};

describe('CashflowPostingSourceAdapter', () => {
  it('sends sale invoices to receivables and purchases to payables', async () => {
    const { adapter, manager } = setup([
      {
        voucher_id: 'v1',
        direction: 'OUT',
        invoice_no: '1',
        serial_no: null,
        net_off_amount: '60.00',
      },
      {
        voucher_id: 'v1',
        direction: 'IN',
        invoice_no: '2',
        serial_no: 'C26',
        net_off_amount: '10.00',
      },
    ]);
    const source = await adapter.load(manager, 'BANK', 'v1');
    expect(source?.settlements).toEqual([
      { accountId: 'r131', amount: 60, description: 'Cấn trừ hóa đơn 1' },
      { accountId: 'p331', amount: 10, description: 'Cấn trừ hóa đơn 2-C26' },
    ]);
  });

  it('SQL lấy TK gốc, chi nhánh và Loại sổ của danh mục cho vế tiền', async () => {
    const { adapter, manager, query } = setup([]);
    await adapter.load(manager, 'BANK', 'v1');
    const sql = query.mock.calls[0][0] as string;
    expect(sql).toContain('coalesce(m.base_account_id, m.id, f.id)');
    expect(sql).toContain('AS money_branch_id');
    expect(sql).toMatch(/book_type[\s\S]*'MANAGEMENT' THEN 0/);
  });

  it('ignores source types it does not own', async () => {
    const { adapter, manager } = setup([]);
    expect(await adapter.load(manager, 'INVOICE', 'v1')).toBeNull();
  });

  it('đọc has_invoice của phiếu: null giữ null, có hay không thành cờ 1 hoặc 0', async () => {
    const unset = setup([]);
    const source = await unset.adapter.load(unset.manager, 'BANK', 'v1');
    expect(unset.query.mock.calls[0][0]).toContain('v.has_invoice');
    expect(source?.invoiceFlag).toBeNull();

    for (const [hasInvoice, flag] of [
      [true, 1],
      [false, 0],
    ] as const) {
      const { adapter, manager } = setup([], { has_invoice: hasInvoice });
      const loaded = await adapter.load(manager, 'BANK', 'v1');
      expect(loaded?.invoiceFlag).toBe(flag);
    }
  });
});
