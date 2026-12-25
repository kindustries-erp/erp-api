import type { EntityManager } from 'typeorm';

import {
  MATCHES_OF_RECEIPTS_SQL,
  RECEIPT_LINE_STATES_SQL,
} from './receipt-invoice.sql';
import {
  lineInvoiceStatus,
  type ReceiptInvoiceStatus,
} from './receipt-invoice-status';

export interface ReceiptMatchedInvoice {
  id: string;
  receiptLineId: string;
  linkId: string;
  qty: number;
  matchedBy: string;
  unitPrice: number;
  invoiceId: string;
  invoiceNo: string;
  invoiceDate: string;
  sellerName: string | null;
}

export interface ReceiptLineInvoiceInfo {
  lineId: string;
  invoiceStatus: ReceiptInvoiceStatus;
  matchedQty: number;
  noInvoiceQty: number;
  matchedInvoices: ReceiptMatchedInvoice[];
}

interface StateRow {
  receiptId: string;
  lineId: string;
  qty: number;
  hasInvoice: boolean | null;
  matchedQty: number;
  noInvoiceQty: number;
}

/** Trạng thái hóa đơn của từng dòng, gom theo phiếu nhập. Hai truy vấn cho cả danh sách phiếu. */
export async function readReceiptInvoiceStates(
  m: Pick<EntityManager, 'query'>,
  receiptIds: string[],
): Promise<Map<string, ReceiptLineInvoiceInfo[]>> {
  const result = new Map<string, ReceiptLineInvoiceInfo[]>();
  if (receiptIds.length === 0) return result;
  const states = (await m.query(RECEIPT_LINE_STATES_SQL, [
    receiptIds,
  ])) as StateRow[];
  const matches = (await m.query(MATCHES_OF_RECEIPTS_SQL, [
    receiptIds,
  ])) as ReceiptMatchedInvoice[];
  for (const row of states) {
    const list = result.get(row.receiptId) ?? [];
    list.push({
      lineId: row.lineId,
      invoiceStatus: lineInvoiceStatus(row),
      matchedQty: row.matchedQty,
      noInvoiceQty: row.noInvoiceQty,
      matchedInvoices: matches.filter((x) => x.receiptLineId === row.lineId),
    });
    result.set(row.receiptId, list);
  }
  return result;
}
