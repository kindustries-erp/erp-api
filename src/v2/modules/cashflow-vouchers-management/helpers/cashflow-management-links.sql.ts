import { toMoney } from '@/v2/core/debts-core';
import type {
  LinkedGarageVoucherRow,
  LinkedInvoiceKind,
  LinkedInvoiceRow,
} from '../dto/cashflow-management-response.dto';

/** Tên đối tác theo chiều hóa đơn: HĐ đầu vào (IN) lấy bên bán, đầu ra (OUT) lấy bên mua. */
const PARTNER_NAME = `CASE WHEN i.direction = 'IN' THEN i.seller_name ELSE i.buyer_name END`;

/**
 * Hóa đơn gắn với dòng tiền `$1`: link tra cứu v2 (`cashflow_invoice_links`) ∪ cấn trừ V1
 * (`erp_invoice_voucher_netoff`, cùng id với dòng tiền). Chỉ đọc; HĐ có cả hai nguồn trả hai dòng khác `kind`.
 */
export const LINKED_INVOICES_SQL = `
  SELECT l.invoice_id AS "invoiceId", 'LINK' AS kind, l.id AS "linkId", l.note,
         NULL::numeric AS "netOffAmount",
         i.invoice_no AS "invoiceNo", i.serial_no AS "serialNo",
         to_char(i.invoice_date, 'YYYY-MM-DD') AS "invoiceDate", i.direction,
         ${PARTNER_NAME} AS "partnerName", i.total_amount AS "totalAmount"
    FROM cashflow_invoice_links l
    JOIN erp_invoices i ON i.id = l.invoice_id
   WHERE l.cashflow_voucher_id = $1 AND l.is_deleted = false
  UNION ALL
  SELECT n.invoice_id, 'NET_OFF', NULL, NULL, n.net_off_amount,
         i.invoice_no, i.serial_no, to_char(i.invoice_date, 'YYYY-MM-DD'),
         i.direction, ${PARTNER_NAME}, i.total_amount
    FROM erp_invoice_voucher_netoff n
    JOIN erp_invoices i ON i.id = n.invoice_id
   WHERE n.bank_transaction_id = $1
  ORDER BY "invoiceDate" NULLS LAST, "invoiceNo"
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
