import {
  INVOICE_DEBT_AGG_SQL,
  invoiceAmountSql,
} from '@/v2/core/data/invoices';
import { vnDateSql } from '@/v2/core/platform/base/helpers/vn-time.util';
import type { TableColumnMap } from '@/common/utils/table-query';

import { LEDGER_DEBTS_SQL } from './ledger-debts.sql';

const amounts = invoiceAmountSql({
  total: 'e.total_amount',
  status: 'e.tax_invoice_status',
  debt: 'd',
});

/** Đối tác của hóa đơn: bán ra (OUT) là bên mua, mua vào (IN) là bên bán. */
const TAX_CODE = `NULLIF(TRIM(CASE WHEN e.direction = 'OUT' THEN e.buyer_tax_code ELSE e.seller_tax_code END), '')`;
const NAME = `NULLIF(TRIM(CASE WHEN e.direction = 'OUT' THEN e.buyer_name ELSE e.seller_name END), '')`;

/**
 * Lớp hóa đơn: một dòng cho mỗi đối tác. Tham số `:direction` là chiều
 * hóa đơn, `:branchId` là chi nhánh đang khóa (null là toàn công ty). Số tiền dùng chung quy tắc với
 * danh sách hóa đơn V2 (`invoiceAmountSql`): hóa đơn điều chỉnh đã ghép và hóa đơn hết hiệu lực tính 0.
 * Đối tác không có MST gom theo tên.
 */
const INVOICE_DEBTS_SQL = `(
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

/**
 * Bảng nguồn `p` của query builder: mỗi đối tác một dòng, ghép lớp sổ cái 131/331 (số chính, gồm cả
 * khoản không hóa đơn Y=0) với lớp hóa đơn (đối chiếu). Đối tác chỉ có ở một lớp vẫn hiện.
 * Khi lọc Y (`:y` khác null) chỉ giữ đối tác có dòng sổ cái khớp. Tham số: xem hai lớp con.
 */
export const PARTNER_DEBTS_SQL = `(
SELECT COALESCE(g.id, i.id) AS id,
       COALESCE(i.tax_code, g.tax_code) AS tax_code,
       COALESCE(g.partner_name, i.partner_name) AS partner_name,
       g.partner_id,
       COALESCE(i.invoice_count, 0) AS invoice_count,
       COALESCE(i.total_amount, 0) AS total_amount,
       COALESCE(i.paid_amount, 0) AS paid_amount,
       COALESCE(i.balance_amount, 0) AS balance_amount,
       i.max_aging_days, i.last_invoice_date,
       COALESCE(g.ledger_debit, 0) AS ledger_debit,
       COALESCE(g.ledger_credit, 0) AS ledger_credit,
       COALESCE(g.ledger_balance, 0) AS ledger_balance,
       COALESCE(g.ledger_balance_y1, 0) AS ledger_balance_y1,
       COALESCE(g.ledger_balance_y0, 0) AS ledger_balance_y0,
       COALESCE(g.pending_balance, 0) AS pending_balance,
       COALESCE(g.ledger_balance, 0) - COALESCE(i.balance_amount, 0) AS difference_amount
  FROM ${INVOICE_DEBTS_SQL} i
  FULL JOIN ${LEDGER_DEBTS_SQL} g ON g.id = i.id
 WHERE (CAST(:y AS smallint) IS NULL OR g.id IS NOT NULL))`;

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
  ledgerDebit: { sql: 'p.ledger_debit', type: 'number' },
  ledgerCredit: { sql: 'p.ledger_credit', type: 'number' },
  ledgerBalance: { sql: 'p.ledger_balance', type: 'number' },
  ledgerBalanceY1: { sql: 'p.ledger_balance_y1', type: 'number' },
  ledgerBalanceY0: { sql: 'p.ledger_balance_y0', type: 'number' },
  pendingBalance: { sql: 'p.pending_balance', type: 'number' },
  differenceAmount: { sql: 'p.difference_amount', type: 'number' },
};

/** Cột số được tổng qua `summary_keys`. */
export const PARTNER_DEBT_SUMMARY_COLUMNS = [
  { key: 'invoiceCount', sql: 'p.invoice_count' },
  { key: 'totalAmount', sql: 'p.total_amount' },
  { key: 'paidAmount', sql: 'p.paid_amount' },
  { key: 'balanceAmount', sql: 'p.balance_amount' },
  { key: 'ledgerDebit', sql: 'p.ledger_debit' },
  { key: 'ledgerCredit', sql: 'p.ledger_credit' },
  { key: 'ledgerBalance', sql: 'p.ledger_balance' },
  { key: 'ledgerBalanceY1', sql: 'p.ledger_balance_y1' },
  { key: 'ledgerBalanceY0', sql: 'p.ledger_balance_y0' },
  { key: 'pendingBalance', sql: 'p.pending_balance' },
  { key: 'differenceAmount', sql: 'p.difference_amount' },
];

/** Lọc theo tình trạng thanh toán của đối tác. */
export const PAYMENT_STATUS_SQL: Record<string, string> = {
  paid: 'p.balance_amount <= 0',
  partial: 'p.balance_amount > 0 AND p.paid_amount > 0',
  unpaid: 'p.balance_amount > 0 AND p.paid_amount <= 0',
};
