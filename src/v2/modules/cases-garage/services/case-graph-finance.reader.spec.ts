import type { GraphNode } from '@/v2/core/engines/document-graph';

import {
  GRAPH_INVOICE_CASES_SQL,
  GRAPH_TRANSACTION_CASES_SQL,
} from '../helpers/case-graph.sql';
import {
  GRAPH_INVOICE_TRANSACTIONS_SQL,
  GRAPH_INVOICES_SQL,
  GRAPH_JOURNALS_SQL,
  GRAPH_TRANSACTION_INVOICES_SQL,
  GRAPH_TRANSACTIONS_SQL,
} from '../helpers/case-graph-finance.sql';
import { CaseGraphFinanceReader } from './case-graph-finance.reader';

const invoice = (id: string) => ({
  id,
  invoice_no: id,
  direction: 'OUT',
  invoice_date: '2026-12-02',
  status: 'CONFIRMED',
  total_amount: '100',
});
const BANK_TXN = {
  id: 't1',
  sourceType: 'BANK',
  voucherType: 'PAYMENT',
  voucherCode: null,
  referenceNumber: 'FT1',
  amount: '500',
  transDate: '2026-12-03',
  partnerName: null,
  bankName: 'VCB',
  accountNumber: '001',
  cashBookName: null,
};
const CASE_ROW = { id: 'c1', caseCode: 'GR-1', status: 'COMPLETED' };
const INVOICE_NODE = { id: 'i1', docType: 'INVOICE' } as GraphNode;
const TXN_NODE = { id: 't1', docType: 'BANK_TXN' } as GraphNode;

const setup = (rows: Record<string, unknown[]>, relations: unknown[] = []) => {
  const query = jest.fn((sql: string, params: unknown[]) =>
    Promise.resolve(
      sql === GRAPH_INVOICES_SQL
        ? (rows[sql] ?? []).filter((r) =>
            (params[0] as string[]).includes((r as { id: string }).id),
          )
        : (rows[sql] ?? []),
    ),
  );
  const reader = new CaseGraphFinanceReader(
    { query } as never,
    {
      findFor: jest.fn().mockResolvedValue(new Map([['i1', { relations }]])),
    } as never,
  );
  return { reader, query };
};

describe('case graph finance reader', () => {
  it('hóa đơn: cấn trừ, phiếu dịch vụ và bút toán, giữ id cạnh cũ', async () => {
    const { reader } = setup({
      [GRAPH_INVOICES_SQL]: [invoice('i1')],
      [GRAPH_INVOICE_TRANSACTIONS_SQL]: [
        { invoiceId: 'i1', transactionId: 't1', amount: '60' },
      ],
      [GRAPH_TRANSACTIONS_SQL]: [BANK_TXN],
      [GRAPH_INVOICE_CASES_SQL]: [CASE_ROW],
      [GRAPH_JOURNALS_SQL]: [
        { id: 'j1', entryNo: 'BT1', status: 'POSTED', totalAmount: '100' },
      ],
    });
    const { nodes, edges } = await reader.expandInvoice(INVOICE_NODE);
    expect(edges.map((e) => [e.id, e.relationType])).toEqual([
      ['e-inv-i1-txn-t1', 'NET_OFF'],
      ['e-case-c1-inv-i1', 'INVOICED_FROM'],
      ['e-inv-i1-gl-j1', 'JOURNAL_POSTED'],
    ]);
    expect(nodes.find((n) => n.id === 't1')).toMatchObject({
      docNo: 'FT1',
      title: 'Ủy nhiệm chi (VCB - 001)',
      metadata: { sourceType: 'BANK', isCredit: false },
    });
  });

  it('cặp chỉ liên kết có loại cạnh riêng và không có số tiền', async () => {
    const { reader } = setup({
      [GRAPH_INVOICES_SQL]: [invoice('i1')],
      [GRAPH_INVOICE_TRANSACTIONS_SQL]: [
        { invoiceId: 'i1', transactionId: 't1', amount: null },
      ],
      [GRAPH_TRANSACTIONS_SQL]: [BANK_TXN],
    });
    const { edges } = await reader.expandInvoice(INVOICE_NODE);
    expect(edges[0]).toMatchObject({
      id: 'e-link-i1-txn-t1',
      relationType: 'CASHFLOW_LINK',
    });
    expect(edges[0].amount).toBeUndefined();
  });

  it('hóa đơn liên quan: cạnh luôn đi từ hóa đơn sau tới hóa đơn gốc', async () => {
    const { reader } = setup(
      { [GRAPH_INVOICES_SQL]: [invoice('i1'), invoice('i0'), invoice('i2')] },
      [
        { id: 'i0', role: 'REPLACES' },
        { id: 'i2', role: 'ADJUSTED_BY' },
        { id: null, role: 'ADJUSTS' },
      ],
    );
    const { nodes, edges } = await reader.expandInvoice(INVOICE_NODE);
    expect(edges.map((e) => [e.id, e.relationType])).toEqual([
      ['e-inv-i1-rel-i0', 'REPLACES'],
      ['e-inv-i2-rel-i1', 'ADJUSTS'],
    ]);
    expect(nodes.find((n) => n.id === 'i0')?.title).toContain('HĐ gốc');
    expect(nodes.find((n) => n.id === 'i2')?.title).toContain('HĐ điều chỉnh');
  });

  it('dòng tiền: hóa đơn, phiếu dịch vụ, bút toán theo chiều ngược', async () => {
    const { reader, query } = setup({
      [GRAPH_TRANSACTION_INVOICES_SQL]: [
        { invoiceId: 'i1', transactionId: 't1', amount: '60' },
      ],
      [GRAPH_INVOICES_SQL]: [invoice('i1')],
      [GRAPH_TRANSACTION_CASES_SQL]: [
        { ...CASE_ROW, amount: '40', isReceipt: false },
      ],
      [GRAPH_JOURNALS_SQL]: [{ id: 'j1', entryNo: null, status: 'PENDING' }],
    });
    const { edges } = await reader.expandTransaction(TXN_NODE);
    expect(edges.map((e) => e.id)).toEqual([
      'e-inv-i1-txn-t1',
      'e-case-c1-txn-t1',
      'e-txn-t1-gl-j1',
    ]);
    expect(edges[1].label).toContain('Chi trực tiếp');
    expect(query).toHaveBeenCalledWith(GRAPH_JOURNALS_SQL, [
      ['BANK', 'CASH'],
      't1',
    ]);
  });

  it('không hỏi DB khi không có id', async () => {
    const { reader, query } = setup({});
    await expect(reader.transactions([])).resolves.toEqual([]);
    expect(query).not.toHaveBeenCalled();
  });

  it('bỏ cấn trừ đã đảo, liên kết đã xóa và bút toán đã hủy', () => {
    for (const sql of [
      GRAPH_INVOICE_TRANSACTIONS_SQL,
      GRAPH_TRANSACTION_INVOICES_SQL,
    ]) {
      expect(sql).toContain('a.reversed_at IS NULL');
      expect(sql).toContain('a.reversal_of_id IS NULL');
      expect(sql).toContain('l.is_deleted = false');
    }
    expect(GRAPH_JOURNALS_SQL).toContain("j.status IN ('PENDING', 'POSTED')");
  });
});
