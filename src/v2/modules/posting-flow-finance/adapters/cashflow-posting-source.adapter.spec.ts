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

const setup = (netted: object[]) => {
  const query = jest
    .fn()
    .mockResolvedValueOnce([row])
    .mockResolvedValueOnce(netted);
  const rules = {
    defaults: jest
      .fn()
      .mockResolvedValue({ receivableId: 'r131', payableId: 'p331' }),
  };
  return {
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

  it('ignores source types it does not own', async () => {
    const { adapter, manager } = setup([]);
    expect(await adapter.load(manager, 'INVOICE', 'v1')).toBeNull();
  });
});
