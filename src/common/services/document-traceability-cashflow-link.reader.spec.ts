import type { DataSource } from 'typeorm';

import {
  cashflowLinkEdgeId,
  expandInvoiceCashflowLinks,
  expandTxnCashflowLinks,
} from './document-traceability-cashflow-link.reader';
import type { TraceGraphState } from './document-traceability-node.helper';

const newState = (): TraceGraphState => ({
  nodes: new Map(),
  edges: new Map(),
  queue: [],
  visited: new Set(),
});

const ds = (rows: unknown[]) =>
  ({ query: jest.fn().mockResolvedValue(rows) }) as unknown as DataSource;

describe('document-traceability-cashflow-link.reader', () => {
  it('hóa đơn → dòng tiền liên kết: thêm node BANK_TXN và cạnh CASHFLOW_LINK', async () => {
    const state = newState();
    await expandInvoiceCashflowLinks(
      ds([
        {
          txn_id: 't1',
          source_type: 'CASH',
          trans_date: '2026-12-10',
          credit_amount: '500000',
          debit_amount: '0',
          reference_number: null,
          correspondent_name: 'KH A',
          cash_book_name: 'Quỹ chính',
        },
      ]),
      'i1',
      0,
      state,
    );
    expect(state.nodes.get('t1')).toMatchObject({
      docType: 'BANK_TXN',
      docNo: 'GBC-t1',
      title: 'Phiếu thu (Quỹ chính)',
      amount: 500000,
      status: 'LINKED',
      depth: 1,
    });
    expect(state.edges.get(cashflowLinkEdgeId('i1', 't1'))).toMatchObject({
      source: 'i1',
      target: 't1',
      relationType: 'CASHFLOW_LINK',
      isTransitive: false,
    });
    expect(state.queue).toEqual([{ id: 't1', type: 'BANK_TXN', depth: 1 }]);
  });

  it('đã có cạnh NET_OFF cùng cặp: không vẽ thêm cạnh LINK', async () => {
    const state = newState();
    state.edges.set('e-inv-i1-txn-t1', {
      id: 'e-inv-i1-txn-t1',
      source: 'i1',
      target: 't1',
      relationType: 'NET_OFF',
      isTransitive: false,
    });
    state.nodes.set('i1', { id: 'i1' } as never);
    await expandTxnCashflowLinks(
      ds([{ invoice_id: 'i1', invoice_no: '123', direction: 'OUT' }]),
      't1',
      1,
      state,
    );
    expect(state.edges.has(cashflowLinkEdgeId('i1', 't1'))).toBe(false);
    expect(state.edges.size).toBe(1);
  });

  it('dòng tiền → hóa đơn liên kết: thêm node INVOICE, cạnh bắc cầu ở độ sâu > 0', async () => {
    const state = newState();
    await expandTxnCashflowLinks(
      ds([
        {
          invoice_id: 'i2',
          invoice_no: '0000456',
          direction: 'OUT',
          invoice_date: '2026-12-01',
          total_amount: '1100000',
          status: 'CONFIRMED',
          buyer_name: 'Cty B',
        },
      ]),
      't1',
      2,
      state,
    );
    expect(state.nodes.get('i2')).toMatchObject({
      docType: 'INVOICE',
      docNo: '0000456',
      statusVariant: 'default',
      depth: 3,
    });
    expect(state.edges.get(cashflowLinkEdgeId('i2', 't1'))?.isTransitive).toBe(
      true,
    );
  });
});
