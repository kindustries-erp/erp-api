import type { GraphNode } from '@/v2/core/engines/document-graph';

import {
  GRAPH_CASE_INVOICE_IDS_SQL,
  GRAPH_CASE_SQL,
  GRAPH_INVOICE_CASES_SQL,
} from '../helpers/case-graph.sql';
import { CaseGraphReader } from './case-graph.reader';

const CASE_ROW = {
  id: 'c1',
  caseCode: 'GR-1',
  licensePlate: '30A-1',
  customerName: 'Khách A',
  status: 'COMPLETED',
  statusName: null,
  kgaraStatusCode: 3,
  externalId: null,
  issuedOn: '2026-12-01',
};
const invoice = (id: string, direction = 'OUT') => ({
  id,
  invoice_no: id,
  direction,
  invoice_date: '2026-12-02',
  status: 'CONFIRMED',
  total_amount: '100',
});
const txn = (id: string) => ({
  id,
  sourceType: 'CASH',
  voucherType: 'RECEIPT',
  voucherCode: 'PT-1',
  referenceNumber: null,
  amount: '500',
  transDate: '2026-12-03',
  partnerName: null,
  bankName: null,
  accountNumber: null,
  cashBookName: 'Quỹ xưởng',
});
const settlement = (id: string, bankTransactionId: string | null) => ({
  id,
  settlementType: 'RECEIPT',
  amount: 50,
  bankTransactionId,
  partnerName: 'Khách A',
  receiptNumber: 'PT-9',
  transDate: '2026-12-03',
  note: null,
  category: null,
});
const CASE_NODE = { id: 'c1', docType: 'GARAGE_CASE' } as GraphNode;

const setup = (o: {
  cases?: unknown[];
  invoices?: unknown[];
  pairs?: unknown[];
  transactions?: unknown[];
  settlements?: unknown[];
}) => {
  const query = jest.fn((sql: string) =>
    Promise.resolve(
      sql === GRAPH_CASE_SQL
        ? (o.cases ?? [])
        : ((o.invoices ?? []) as { id: string }[]).map(({ id }) => ({ id })),
    ),
  );
  const finance = {
    invoices: jest.fn().mockResolvedValue(o.invoices ?? []),
    invoicePairs: jest.fn().mockResolvedValue(o.pairs ?? []),
    transactions: jest.fn().mockResolvedValue(o.transactions ?? []),
    expandInvoice: jest.fn().mockResolvedValue({ nodes: [], edges: [] }),
    expandTransaction: jest.fn().mockResolvedValue({ nodes: [], edges: [] }),
  };
  const reader = new CaseGraphReader(
    { query } as never,
    {
      settlementDetails: jest.fn().mockResolvedValue(o.settlements ?? []),
    } as never,
    finance as never,
  );
  return { reader, finance };
};

describe('case graph reader', () => {
  it('nút gốc lấy từ phiếu V2, phiếu thiếu tên trạng thái vẫn có tên', async () => {
    const { reader } = setup({ cases: [CASE_ROW] });
    await expect(reader.root('c1')).resolves.toMatchObject({
      docNo: 'GR-1',
      title: 'Sổ báo giá (30A-1)',
      status: 'Kết thúc',
      statusVariant: 'default',
      amount: null,
    });
  });

  it('không có phiếu thì không có nút gốc', async () => {
    await expect(setup({}).reader.root('c1')).resolves.toBeNull();
  });

  it('hóa đơn bán và mua có loại cạnh riêng', async () => {
    const { reader } = setup({
      invoices: [invoice('i1'), invoice('i2', 'IN')],
    });
    const { edges } = await reader.expand(CASE_NODE);
    expect(edges.map((e) => [e.id, e.relationType])).toEqual([
      ['e-case-c1-inv-i1', 'INVOICED_FROM'],
      ['e-case-c1-inv-i2', 'EXPENSE_FOR'],
    ]);
  });

  it('gộp các khoản thu cùng dòng tiền; khoản chưa nối thành nút ghi tay', async () => {
    const { reader } = setup({
      transactions: [txn('t1')],
      settlements: [
        settlement('s1', 't1'),
        settlement('s2', 't1'),
        settlement('s3', null),
      ],
    });
    const { nodes, edges } = await reader.expand(CASE_NODE);
    expect(nodes.map((n) => [n.id, n.title, n.netOffAmount])).toEqual([
      ['t1', 'Phiếu thu (Quỹ xưởng)', 100],
      ['manual-s3', 'Khoản thu ngoài ERP (Khách A)', 50],
    ]);
    expect(nodes[0].partnerName).toBe('Khách A');
    expect(edges.map((e) => [e.id, e.amount, e.isTransitive])).toEqual([
      ['e-case-c1-txn-t1', 100, undefined],
      ['e-case-c1-manual-s3', 50, undefined],
    ]);
  });

  it('dòng tiền đã xóa thì khoản thu vẫn hiện như ghi tay', async () => {
    const { reader } = setup({ settlements: [settlement('s1', 't-xoa')] });
    const { nodes } = await reader.expand(CASE_NODE);
    expect(nodes.map((n) => n.id)).toEqual(['manual-s1']);
  });

  it('chỉ đánh dấu bắc cầu khi dòng tiền cấn trừ hóa đơn của phiếu, không phải khi chỉ liên kết', async () => {
    const run = async (amount: string | null) => {
      const { reader } = setup({
        invoices: [invoice('i1')],
        pairs: [{ invoiceId: 'i1', transactionId: 't1', amount }],
        transactions: [txn('t1')],
        settlements: [settlement('s1', 't1')],
      });
      const { edges } = await reader.expand(CASE_NODE);
      return edges.find((e) => e.id === 'e-case-c1-txn-t1')?.isTransitive;
    };
    await expect(run('50')).resolves.toBe(true);
    await expect(run(null)).resolves.toBeUndefined();
  });

  it('nút ghi tay và bút toán không đọc tiếp', async () => {
    const { reader, finance } = setup({});
    await reader.expand({
      id: 'manual-s1',
      docType: 'BANK_TXN',
      metadata: { isOffSystem: true },
    } as unknown as GraphNode);
    await reader.expand({ id: 'j1', docType: 'JOURNAL_ENTRY' } as GraphNode);
    expect(finance.expandTransaction).not.toHaveBeenCalled();
  });

  it('không dò hóa đơn theo mã khi mã phiếu bị trùng, ở cả hai chiều', () => {
    for (const sql of [GRAPH_CASE_INVOICE_IDS_SQL, GRAPH_INVOICE_CASES_SQL]) {
      expect(sql).toContain('NOT EXISTS (SELECT 1 FROM cases_garage o');
      expect(sql).toContain('l.id IS NOT NULL OR');
    }
  });
});
