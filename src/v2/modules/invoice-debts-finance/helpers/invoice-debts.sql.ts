import {
  INVOICE_DEBT_AGG_SQL,
  invoiceAmountSql,
} from '@/v2/core/data/invoices';
import { vnDateSql } from '@/v2/core/platform/base/helpers/vn-time.util';
import type { TableColumnMap } from '@/common/utils/table-query';

const amounts = invoiceAmountSql({
  total: 'e.total_amount',
  status: 'e.tax_invoice_status',
  debt: 'd',
});

/** Đối tác của hóa đơn: bán ra (OUT) là bên mua, mua vào (IN) là bên bán. */
const TAX_CODE = `NULLIF(TRIM(CASE WHEN e.direction = 'OUT' THEN e.buyer_tax_code ELSE e.seller_tax_code END), '')`;
const NAME = `NULLIF(TRIM(CASE WHEN e.direction = 'OUT' THEN e.buyer_name ELSE e.seller_name END), '')`;

/**
 * Một dòng cho mỗi đối tác, dùng làm bảng nguồn `p` của query builder. Tham số `:direction` là chiều
 * hóa đơn, `:branchId` là chi nhánh đang khóa (null là toàn công ty). Số tiền dùng chung quy tắc với
 * danh sách hóa đơn V2 (`invoiceAmountSql`): hóa đơn điều chỉnh đã ghép và hóa đơn hết hiệu lực tính 0.
 * Đối tác không có MST gom theo tên.
 */
export const PARTNER_DEBTS_SQL = `(
SELECT COALESCE(${TAX_CODE}, 'NAME:' || COALESCE(${NAME}, '')) AS id,
       MAX(${TAX_CODE}) AS tax_code,
       MAX(${NAME}) AS partner_name,
       COUNT(*) FILTER (WHERE ${amounts.effective} <> 0)::int AS invoice_count,
       COALESCE(SUM(${amounts.effective}), 0) AS total_amount,
       COALESCE(SUM(${amounts.paid}), 0) AS paid_amount,
       COALESCE(SUM(${amounts.remaining}), 0) AS balance_amount,
       MAX((${vnDateSql('now()')})::date - e.invoice_date)
         FILTER (WHERE ${amounts.remaining} > 0) AS max_aging_days,
       MAX(e.invoice_date) AS last_invoice_date
  FROM finance_invoices e
  LEFT JOIN ${INVOICE_DEBT_AGG_SQL} d ON d.invoice_id = e.id
 WHERE e.is_deleted = false AND e.direction = :direction
   AND (CAST(:branchId AS uuid) IS NULL OR CAST(:branchId AS uuid) = ANY(e.branch_ids))
 GROUP BY 1)`;

/** Cột lọc và sắp xếp của bảng công nợ (whitelist; SQL không lấy từ input). */
export const PARTNER_DEBT_COLUMNS: TableColumnMap = {
  partnerName: { sql: 'p.partner_name', type: 'text' },
  taxCode: { sql: 'p.tax_code', type: 'text' },
  invoiceCount: { sql: 'p.invoice_count', type: 'number' },
  totalAmount: { sql: 'p.total_amount', type: 'number' },
  paidAmount: { sql: 'p.paid_amount', type: 'number' },
  balanceAmount: { sql: 'p.balance_amount', type: 'number' },
  maxAgingDays: { sql: 'p.max_aging_days', type: 'number' },
  lastInvoiceDate: { sql: 'p.last_invoice_date', type: 'date' },
};

/** Cột số được tổng qua `summary_keys`. */
export const PARTNER_DEBT_SUMMARY_COLUMNS = [
  { key: 'invoiceCount', sql: 'p.invoice_count' },
  { key: 'totalAmount', sql: 'p.total_amount' },
  { key: 'paidAmount', sql: 'p.paid_amount' },
  { key: 'balanceAmount', sql: 'p.balance_amount' },
];

/** Lọc theo tình trạng thanh toán của đối tác. */
export const PAYMENT_STATUS_SQL: Record<string, string> = {
  paid: 'p.balance_amount <= 0',
  partial: 'p.balance_amount > 0 AND p.paid_amount > 0',
  unpaid: 'p.balance_amount > 0 AND p.paid_amount <= 0',
};
