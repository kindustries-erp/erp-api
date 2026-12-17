import type { DataSource } from 'typeorm';

import {
  addTraceEdge,
  buildInvoiceTraceNodeFields,
  enqueueTraceNode,
  type TraceGraphState,
} from './document-traceability-node.helper';

/**
 * Cạnh "Hóa đơn liên kết" (link-only, `cashflow_invoice_links`): dòng tiền V2 ↔ hóa đơn, không cấn trừ.
 * Dòng tiền V2 cùng id với `erp_bank_transactions` (mirror), nên node vẫn là `BANK_TXN`.
 * Cặp đã có cạnh NET_OFF thì không vẽ thêm cạnh LINK.
 */

const INVOICE_LINKED_TXNS_SQL = `
  SELECT l.note, t.id AS txn_id, t.source_type, t.trans_date, t.debit_amount, t.credit_amount,
         t.reference_number, t.correspondent_name, b.bank_name, b.account_number, c.name AS cash_book_name
    FROM cashflow_invoice_links l
    JOIN erp_bank_transactions t ON t.id = l.cashflow_voucher_id AND t.is_deleted = false
    LEFT JOIN erp_bank_accounts b ON t.bank_account_id = b.id
    LEFT JOIN erp_cash_books c ON t.cash_book_id = c.id
   WHERE l.invoice_id = $1 AND l.is_deleted = false`;

const TXN_LINKED_INVOICES_SQL = `
  SELECT l.note, i.id AS invoice_id, i.invoice_no, i.serial_no, i.direction, i.invoice_date, i.total_amount,
         i.pre_vat_amount, i.vat_rate, i.vat_amount, i.discount_amount, i.description, i.status,
         i.seller_name, i.buyer_name, i.buyer_personal_name, i.purchase_order_id, i.sales_order_id,
         i.journal_entry_id
    FROM cashflow_invoice_links l
    JOIN erp_invoices i ON i.id = l.invoice_id AND i.is_deleted = false
   WHERE l.cashflow_voucher_id = $1 AND l.is_deleted = false`;

type Row = Record<string, string | number | null>;

/** Id cạnh NET_OFF giữa hóa đơn và dòng tiền (cùng mẫu với reader hóa đơn). */
const netOffEdgeId = (invoiceId: string, txnId: string) =>
  `e-inv-${invoiceId}-txn-${txnId}`;
export const cashflowLinkEdgeId = (invoiceId: string, txnId: string) =>
  `e-link-${invoiceId}-txn-${txnId}`;

function addLinkEdge(
  state: TraceGraphState,
  invoiceId: string,
  txnId: string,
  depth: number,
): void {
  if (state.edges.has(netOffEdgeId(invoiceId, txnId))) return;
  addTraceEdge(state, {
    id: cashflowLinkEdgeId(invoiceId, txnId),
    source: invoiceId,
    target: txnId,
    relationType: 'CASHFLOW_LINK',
    label: 'Hóa đơn liên kết (không cấn trừ)',
    isTransitive: depth > 0,
  });
}

/** Hóa đơn → các dòng tiền liên kết (link-only). Gọi SAU khi đã vẽ cạnh NET_OFF. */
export async function expandInvoiceCashflowLinks(
  dataSource: DataSource,
  invoiceId: string,
  currentDepth: number,
  state: TraceGraphState,
): Promise<void> {
  const rows = (await dataSource.query(INVOICE_LINKED_TXNS_SQL, [
    invoiceId,
  ])) as Row[];
  for (const r of rows) {
    const txnId = String(r.txn_id);
    if (!state.nodes.has(txnId)) {
      const isCredit = Number(r.credit_amount || 0) > 0;
      const sourceLabel =
        r.source_type === 'BANK'
          ? `${r.bank_name || 'Ngân hàng'} - ${r.account_number || ''}`.trim()
          : String(r.cash_book_name || 'Sổ quỹ');
      state.nodes.set(txnId, {
        id: txnId,
        docType: 'BANK_TXN',
        docNo:
          (r.reference_number as string) ||
          `${isCredit ? 'GBC' : 'UNC'}-${txnId.slice(0, 8)}`,
        title: `${r.source_type === 'BANK' ? (isCredit ? 'Giấy báo có' : 'Ủy nhiệm chi') : 'Phiếu ' + (isCredit ? 'thu' : 'chi')} (${sourceLabel})`,
        date: r.trans_date
          ? new Date(r.trans_date).toISOString().slice(0, 10)
          : null,
        amount: Number(isCredit ? r.credit_amount : r.debit_amount) || 0,
        status: 'LINKED',
        statusVariant: 'secondary',
        partnerName: (r.correspondent_name as string) ?? undefined,
        depth: currentDepth + 1,
      });
      enqueueTraceNode(state, {
        id: txnId,
        type: 'BANK_TXN',
        depth: currentDepth + 1,
      });
    }
    addLinkEdge(state, invoiceId, txnId, currentDepth);
  }
}

/** Dòng tiền → các hóa đơn liên kết (link-only). Gọi SAU khi đã vẽ cạnh NET_OFF. */
export async function expandTxnCashflowLinks(
  dataSource: DataSource,
  txnId: string,
  currentDepth: number,
  state: TraceGraphState,
): Promise<void> {
  const rows = (await dataSource.query(TXN_LINKED_INVOICES_SQL, [
    txnId,
  ])) as Row[];
  for (const r of rows) {
    const invoiceId = String(r.invoice_id);
    if (!state.nodes.has(invoiceId)) {
      const inv = buildInvoiceTraceNodeFields(r);
      state.nodes.set(invoiceId, {
        id: invoiceId,
        docType: 'INVOICE',
        docNo: String(r.invoice_no ?? ''),
        title: inv.title,
        date: (r.invoice_date as string) ?? null,
        amount: inv.amount,
        status: (r.status as string) ?? null,
        statusVariant:
          r.status === 'CONFIRMED' || r.status === 'ACTIVE'
            ? 'default'
            : 'secondary',
        partnerName: inv.partnerName,
        depth: currentDepth + 1,
        metadata: inv.metadata,
      });
      enqueueTraceNode(state, {
        id: invoiceId,
        type: 'INVOICE',
        depth: currentDepth + 1,
      });
    }
    addLinkEdge(state, invoiceId, txnId, currentDepth);
  }
}
