import { NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

/** Bước của đơn mua có phát sinh bút toán: nhập kho, xác nhận nhận hàng không qua kho, hóa đơn mua, chi tiền. */
export type GarageOrderPostingStep =
  | 'RECEIPT'
  | 'ACCEPTANCE'
  | 'INVOICE'
  | 'PAYMENT';

export interface GarageOrderPostingEntry {
  id: string;
  entryNo: string;
  /** `PENDING` chờ duyệt, `POSTED` đã ghi sổ, `REJECTED`, `CANCELLED`. */
  status: string;
  totalAmount: number;
  /** Sổ của bút toán: 1 có hóa đơn, 0 không hóa đơn; null là bút toán cũ chưa có cờ. */
  invoiceFlag: number | null;
}

export interface GarageOrderPostingRow {
  step: GarageOrderPostingStep;
  documentId: string;
  documentNo: string;
  documentDate: string;
  amount: number;
  /** Bút toán mới nhất ở từng sổ của chứng từ, sổ có hóa đơn trước; rỗng là chưa phát sinh. */
  entries: GarageOrderPostingEntry[];
  /** Bút toán đầu của `entries`, null khi rỗng. */
  entry: GarageOrderPostingEntry | null;
}

interface PostingSqlRow {
  step: GarageOrderPostingStep;
  document_id: string;
  document_no: string;
  document_date: string;
  amount: string;
  entry_id: string | null;
  entry_no: string | null;
  entry_status: string | null;
  entry_amount: string | null;
  entry_flag: number | null;
}

/**
 * Chứng từ còn hiệu lực của đơn mua và bút toán mới nhất ở từng sổ của mỗi chứng từ. Phiếu chi đã gắn dòng tiền
 * kế toán thì bút toán nằm ở dòng tiền đó (nguồn `BANK`/`CASH`), nên tra theo id dòng tiền.
 */
const ORDER_POSTINGS_SQL = `
  WITH docs AS (
    SELECT 'RECEIPT' AS step, ARRAY['GOODS_RECEIPT'] AS source_types, r.id AS source_id,
           r.id AS document_id, r.receipt_no AS document_no,
           r.receipt_date::date::text AS document_date, r.total_amount AS amount, r.created_at
      FROM goods_receipts_garage r
     WHERE r.garage_procurement_order_id = $1 AND r.is_deleted = false AND r.status = 'POSTED'
    UNION ALL
    SELECT 'ACCEPTANCE', ARRAY['PURCHASE_ACCEPTANCE'], a.id, a.id, o.order_no,
           to_char(a.accepted_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD'),
           round(a.qty * coalesce(l.unit_price, 0), 2), a.created_at
      FROM proc_order_acceptances_garage a
      JOIN proc_order_lines_garage l ON l.id = a.order_line_id
      JOIN proc_orders_garage o ON o.id = a.order_id
     WHERE a.order_id = $1 AND a.is_voided = false
    UNION ALL
    SELECT 'INVOICE', ARRAY['INVOICE'], i.id, i.id,
           coalesce(nullif(concat_ws('-', nullif(i.serial_no, ''), nullif(i.invoice_no, '')), ''), 'HĐ'),
           i.invoice_date::date::text, i.total_amount, i.created_at
      FROM proc_orders_garage o
      JOIN finance_invoices i ON i.id = o.supplier_invoice_id AND i.is_deleted = false
     WHERE o.id = $1
    UNION ALL
    SELECT 'PAYMENT', ARRAY['GARAGE_PAYMENT', 'BANK', 'CASH'],
           coalesce(v.cashflow_management_id, v.id), v.id, v.voucher_code,
           v.trans_date::text, v.amount, v.created_at
      FROM cashflow_vouchers_garage v
     WHERE v.procurement_order_id = $1 AND v.is_deleted = false
       AND v.voucher_type = 'PAYMENT' AND v.status = 'PAID'
  )
  SELECT d.step, d.document_id, d.document_no, d.document_date, d.amount,
         j.id AS entry_id, j.entry_no, j.status AS entry_status, j.total_amount AS entry_amount,
         j.invoice_flag AS entry_flag
    FROM docs d
    LEFT JOIN LATERAL (
      SELECT DISTINCT ON (coalesce(e.invoice_flag, -1))
             e.id, e.entry_no, e.status, e.total_amount, e.invoice_flag
        FROM journal_entries_finance e
       WHERE e.source_id = d.source_id AND e.source_type = ANY(d.source_types)
         AND e.is_deleted = false
       ORDER BY coalesce(e.invoice_flag, -1), e.created_at DESC
    ) j ON true
   ORDER BY d.document_date, d.created_at, d.step, d.document_id, j.invoice_flag DESC NULLS LAST
`;

/** Sổ chỉ còn bút toán đã từ chối hoặc hủy thì bỏ, trừ khi chứng từ không còn bút toán hiệu lực nào. */
const currentEntries = (
  entries: GarageOrderPostingEntry[],
): GarageOrderPostingEntry[] => {
  const live = entries.filter(
    (e) => e.status === 'PENDING' || e.status === 'POSTED',
  );
  return live.length ? live : entries.slice(0, 1);
};

export async function readGarageOrderPostings(
  manager: EntityManager,
  orderId: string,
): Promise<GarageOrderPostingRow[]> {
  const [order] = (await manager.query(
    `SELECT id FROM proc_orders_garage WHERE id = $1 AND is_deleted = false`,
    [orderId],
  )) as { id: string }[];
  if (!order) throw new NotFoundException('Không tìm thấy đơn mua');
  const rows = (await manager.query(ORDER_POSTINGS_SQL, [
    orderId,
  ])) as PostingSqlRow[];
  const docs = new Map<string, GarageOrderPostingRow>();
  for (const r of rows) {
    const key = `${r.step}:${r.document_id}`;
    const doc = docs.get(key) ?? {
      step: r.step,
      documentId: r.document_id,
      documentNo: r.document_no,
      documentDate: r.document_date,
      amount: Number(r.amount),
      entries: [],
      entry: null,
    };
    docs.set(key, doc);
    if (r.entry_id) {
      doc.entries.push({
        id: r.entry_id,
        entryNo: r.entry_no ?? '',
        status: r.entry_status ?? '',
        totalAmount: Number(r.entry_amount),
        invoiceFlag: r.entry_flag,
      });
    }
  }
  return [...docs.values()].map((doc) => {
    const entries = currentEntries(doc.entries);
    return { ...doc, entries, entry: entries[0] ?? null };
  });
}
