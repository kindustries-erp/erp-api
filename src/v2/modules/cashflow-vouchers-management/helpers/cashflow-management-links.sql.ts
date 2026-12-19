import { toMoney } from '@/v2/core/flows/debts';
import { sourceNettedSql } from '@/v2/modules/netoff-flow-finance/helpers/netoff-ledger.sql';
import type {
  LinkedGarageVoucherRow,
  LinkedInvoiceKind,
  LinkedInvoiceRow,
} from '../dto/cashflow-management-response.dto';

/** Tên đối tác theo chiều hóa đơn: HĐ đầu vào (IN) lấy bên bán, đầu ra (OUT) lấy bên mua. */
const PARTNER_NAME = `CASE WHEN i.direction = 'IN' THEN i.seller_name ELSE i.buyer_name END`;

/**
 * Hóa đơn gắn với dòng tiền `$1`: link tra cứu v2 (`cashflow_invoice_links`) ∪ cấn trừ trong sổ V2
 * (`finance_netoff_allocations`, phân bổ còn hiệu lực). Chỉ đọc; HĐ có cả hai nguồn trả hai dòng khác `kind`.
 */
export const LINKED_INVOICES_SQL = `
  SELECT l.invoice_id AS "invoiceId", 'LINK' AS kind, l.id AS "linkId", l.note,
         NULL::numeric AS "netOffAmount",
         i.invoice_no AS "invoiceNo", i.serial_no AS "serialNo",
         to_char(i.invoice_date, 'YYYY-MM-DD') AS "invoiceDate", i.direction,
         ${PARTNER_NAME} AS "partnerName", i.total_amount AS "totalAmount"
    FROM cashflow_invoice_links l
    JOIN finance_invoices i ON i.id = l.invoice_id
   WHERE l.cashflow_voucher_id = $1 AND l.is_deleted = false
  UNION ALL
  SELECT n.invoice_id, 'NET_OFF', NULL, NULL, n.net_off_amount,
         i.invoice_no, i.serial_no, to_char(i.invoice_date, 'YYYY-MM-DD'),
         i.direction, ${PARTNER_NAME}, i.total_amount
    FROM (SELECT a.target_id AS invoice_id, sum(a.amount) AS net_off_amount
            FROM finance_netoff_allocations a
           WHERE a.source_type = 'CASHFLOW' AND a.target_type = 'INVOICE'
             AND a.reversed_at IS NULL AND a.reversal_of_id IS NULL
             AND a.source_id = $1
           GROUP BY a.target_id) n
    JOIN finance_invoices i ON i.id = n.invoice_id
  ORDER BY "invoiceDate" NULLS LAST, "invoiceNo"
`;

/**
 * Id hóa đơn gắn với dòng `v` của query list: link tra cứu v2 ∪ cấn trừ sổ V2, cùng nguồn với
 * `LINKED_INVOICES_SQL`. Dùng trong subquery cột tính (chuỗi cố định, không nhận input).
 */
const ROW_INVOICE_IDS = `
  SELECT l.invoice_id FROM cashflow_invoice_links l
   WHERE l.cashflow_voucher_id = v.id AND l.is_deleted = false
  UNION
  SELECT a.target_id FROM finance_netoff_allocations a
   WHERE a.source_type = 'CASHFLOW' AND a.target_type = 'INVOICE'
     AND a.reversed_at IS NULL AND a.reversal_of_id IS NULL
     AND a.source_id = v.id`;

/** `LINKED` khi dòng có ít nhất một hóa đơn (link v2 hoặc cấn trừ). */
export const ROW_LINK_STATUS_SQL = `(CASE WHEN EXISTS (${ROW_INVOICE_IDS}) THEN 'LINKED' ELSE 'UNLINKED' END)`;

/** Các số hóa đơn của dòng, nối bằng dấu phẩy; không có thì NULL. */
export const ROW_INVOICE_NOS_SQL = `(SELECT string_agg(i.invoice_no, ', ' ORDER BY i.invoice_no)
    FROM finance_invoices i WHERE i.id IN (${ROW_INVOICE_IDS}))`;

/** Số đã cấn vào hóa đơn của dòng `v` (sổ cấn trừ V2). */
const ROW_NETTED_SQL = sourceNettedSql('v.id');

export const ROW_UNNETTED_SQL = `greatest(v.amount - ${ROW_NETTED_SQL}, 0)`;

/** `NONE` chưa cấn, `PARTIAL` cấn một phần, `FULL` cấn đủ số tiền của dòng. */
export const ROW_NETOFF_STATUS_SQL = `(CASE WHEN ${ROW_NETTED_SQL} <= 0 THEN 'NONE'
    WHEN ${ROW_NETTED_SQL} >= v.amount THEN 'FULL' ELSE 'PARTIAL' END)`;

/** Số đã cấn của cả trang list. $1 uuid[] id dòng tiền. */
export const PAGE_NETTED_SQL = `
  SELECT a.source_id AS "voucherId", sum(a.amount)::float8 AS netted
    FROM finance_netoff_allocations a
   WHERE a.source_type = 'CASHFLOW' AND a.target_type = 'INVOICE'
     AND a.reversed_at IS NULL AND a.reversal_of_id IS NULL
     AND a.source_id = ANY($1::uuid[])
   GROUP BY 1
`;

/** Hóa đơn của cả trang list. $1 uuid[] id dòng tiền. */
export const PAGE_INVOICES_SQL = `
  SELECT x.voucher_id AS "voucherId", x.invoice_id AS "invoiceId", x.kind,
         i.invoice_no AS "invoiceNo", i.serial_no AS "serialNo"
    FROM (
      SELECT l.cashflow_voucher_id AS voucher_id, l.invoice_id, 'LINK' AS kind
        FROM cashflow_invoice_links l
       WHERE l.cashflow_voucher_id = ANY($1::uuid[]) AND l.is_deleted = false
      UNION
      SELECT DISTINCT a.source_id, a.target_id, 'NET_OFF'
        FROM finance_netoff_allocations a
       WHERE a.source_type = 'CASHFLOW' AND a.target_type = 'INVOICE'
         AND a.reversed_at IS NULL AND a.reversal_of_id IS NULL
         AND a.source_id = ANY($1::uuid[])
    ) x
    JOIN finance_invoices i ON i.id = x.invoice_id
   ORDER BY x.voucher_id, i.invoice_no, x.kind
`;

/** Phiếu thu chi garage nối với dòng tiền `$1` (chưa xóa mềm). */
export const LINKED_GARAGE_VOUCHERS_SQL = `
  SELECT g.id, g.voucher_code AS "voucherCode", g.voucher_type AS "voucherType",
         g.status, to_char(g.trans_date, 'YYYY-MM-DD') AS "transDate", g.amount,
         g.license_plate AS "licensePlate", g.partner_name AS "partnerName"
    FROM cashflow_vouchers_garage g
   WHERE g.cashflow_management_id = $1 AND g.is_deleted = false
   ORDER BY g.trans_date, g.voucher_code
`;

export interface LinkedInvoiceSqlRow {
  invoiceId: string;
  kind: LinkedInvoiceKind;
  linkId: string | null;
  note: string | null;
  netOffAmount: string | null;
  invoiceNo: string | null;
  serialNo: string | null;
  invoiceDate: string | null;
  direction: string | null;
  partnerName: string | null;
  totalAmount: string | null;
}

export function toLinkedInvoiceRow(r: LinkedInvoiceSqlRow): LinkedInvoiceRow {
  return {
    invoiceId: r.invoiceId,
    kind: r.kind,
    invoiceNo: r.invoiceNo,
    serialNo: r.serialNo,
    invoiceDate: r.invoiceDate,
    direction: r.direction,
    partnerName: r.partnerName,
    totalAmount: toMoney(r.totalAmount ?? 0),
    netOffAmount: r.netOffAmount === null ? null : toMoney(r.netOffAmount),
    linkId: r.linkId,
    note: r.note,
  };
}

export type LinkedGarageVoucherSqlRow = Omit<
  LinkedGarageVoucherRow,
  'amount'
> & { amount: string };

export function toLinkedGarageVoucherRow(
  r: LinkedGarageVoucherSqlRow,
): LinkedGarageVoucherRow {
  return { ...r, amount: toMoney(r.amount) };
}
