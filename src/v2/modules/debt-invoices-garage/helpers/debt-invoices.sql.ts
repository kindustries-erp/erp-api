import { invoiceSearchCondition } from '@/v2/core/data/invoices/helpers/invoice-search.sql';
import {
  INVOICE_DEBT_AGG_SQL,
  invoiceAmountSql,
} from '@/v2/core/data/invoices/helpers/invoice-effective-amount.sql';
import {
  INVOICE_DEBT_JOIN,
  NETOFF_INVOICE_COLUMNS,
  NOT_PENDING_ADJUSTMENT,
} from '@/v2/modules/netoff-flow-finance/helpers/netoff-flow.sql';

/** Loại nguồn, đích và hạn mức của dòng cấn hóa đơn trong `finance_netoff_allocations`. */
export const INVOICE_SOURCE_TYPE = 'INVOICE';
export const GARAGE_DEBT_TARGET_TYPE = 'GARAGE_DEBT';

const ACTIVE = `a.source_type = 'INVOICE' AND a.target_type = 'GARAGE_DEBT'
     AND a.reversed_at IS NULL AND a.reversal_of_id IS NULL`;

const PARTNER = `CASE i.direction WHEN 'OUT' THEN coalesce(nullif(i.buyer_name, ''), i.buyer_personal_name)
            ELSE i.seller_name END`;

/** Hóa đơn đã cấn vào các khoản nợ garage, một dòng mỗi hóa đơn. */
const USED_AGG = `(SELECT a.source_id, sum(a.amount) AS amount
     FROM finance_netoff_allocations a WHERE ${ACTIVE} GROUP BY a.source_id)`;

/** Giá trị hóa đơn sau điều chỉnh. Không trừ tiền đã thu qua sao kê: hai việc độc lập. */
const EFFECTIVE = invoiceAmountSql({
  total: 'i.total_amount',
  status: 'i.tax_invoice_status',
  debt: 'debt',
}).effective;
const REMAINING = `(${EFFECTIVE} - coalesce(used.amount, 0))`;

/** Khóa khoản nợ theo thứ tự id, kể cả khoản đã hết hiệu lực để còn gỡ được. $1 uuid[]. */
export const LOCK_DEBTS_SQL = `
SELECT d.id, d.direction, d.party_type AS "partyType", d.party_key AS "partyKey",
       coalesce(nullif(d.party_name, ''), d.party_code) AS "partyLabel",
       d.original_amount::float8 AS "originalAmount",
       (d.is_deleted = false AND d.status <> 'VOID' AND d.excluded = false) AS active
  FROM debts_garage d
 WHERE d.id = ANY($1::uuid[])
 ORDER BY d.id
   FOR UPDATE`;

/** Phiếu dịch vụ của từng khoản nợ. $1 uuid[]. */
export const DEBT_CASES_SQL = `
SELECT d.id AS "debtId", d.case_id AS "caseId", d.direction
  FROM debts_garage d WHERE d.id = ANY($1::uuid[])`;

/** Hóa đơn ngoài chi nhánh được phép. $1 uuid[] hóa đơn, $2 chi nhánh. */
export const INVOICES_OUT_OF_BRANCH_SQL = `
SELECT i.id FROM finance_invoices i
 WHERE i.id = ANY($1::uuid[]) AND NOT ($2::uuid = ANY(i.branch_ids)) LIMIT 1`;

export interface CaseDebtRow {
  id: string;
  direction: 'RECEIVABLE' | 'PAYABLE';
  partyType: string;
  partyKey: string;
  partyCode: string;
  partyName: string | null;
  originalAmount: number;
  settledAmount: number;
  active: boolean;
}

/** Khoản nợ của một phiếu. $1 id phiếu. */
export const CASE_DEBTS_SQL = `
SELECT d.id, d.direction, d.party_type AS "partyType", d.party_key AS "partyKey",
       d.party_code AS "partyCode", d.party_name AS "partyName",
       d.original_amount::float8 AS "originalAmount", d.settled_amount::float8 AS "settledAmount",
       (d.is_deleted = false AND d.status <> 'VOID' AND d.excluded = false) AS active
  FROM debts_garage d
 WHERE d.case_id = $1::uuid
 ORDER BY CASE d.party_type WHEN 'CUSTOMER' THEN 1 WHEN 'INSURER' THEN 2 WHEN 'SUPPLIER' THEN 3 ELSE 4 END,
          (d.party_key = ''), d.party_key, d.id`;

/** Lần cấn còn hiệu lực của các khoản nợ, kèm các cột để biết hóa đơn còn dùng được không. $1 uuid[]. */
export const DEBT_ALLOCATIONS_SQL = `
SELECT al.id AS "allocationId", al.target_id AS "debtId", al.amount::float8 AS amount,
       to_char(i.invoice_date, 'YYYY-MM-DD') AS "issueDate", ${PARTNER} AS "partnerName",
       ${NETOFF_INVOICE_COLUMNS}
  FROM finance_netoff_allocations al
  JOIN finance_invoices i ON i.id = al.source_id
  ${INVOICE_DEBT_JOIN}
 WHERE al.source_type = 'INVOICE' AND al.target_type = 'GARAGE_DEBT'
   AND al.target_id = ANY($1::uuid[])
   AND al.reversed_at IS NULL AND al.reversal_of_id IS NULL
 ORDER BY al.created_at, al.id`;

/** Hóa đơn đã gắn vào phiếu còn dư để cấn vào khoản nợ. $1 id phiếu. */
export const LINKED_INVOICES_SQL = `
SELECT i.id AS "invoiceId",
       CASE i.direction WHEN 'OUT' THEN 'RECEIVABLE' ELSE 'PAYABLE' END AS direction,
       concat_ws('-', nullif(i.serial_no, ''), i.invoice_no) AS code,
       to_char(i.invoice_date, 'YYYY-MM-DD') AS "issueDate", ${PARTNER} AS "partnerName",
       ${REMAINING}::float8 AS remaining
  FROM case_invoice_links_garage l
  JOIN finance_invoices i ON i.id = l.invoice_id AND i.is_deleted = false
  ${INVOICE_DEBT_JOIN}
  LEFT JOIN LATERAL (SELECT sum(a.amount) AS amount FROM finance_netoff_allocations a
                      WHERE ${ACTIVE} AND a.source_id = i.id) used ON true
 WHERE l.case_id = $1::uuid AND ${REMAINING} > 0 AND ${NOT_PENDING_ADJUSTMENT}
 ORDER BY i.invoice_date, i.id`;

/**
 * Hóa đơn mà các dòng sao kê trả cho khoản nợ đang cấn vào: khoản nợ ← phiếu thu chi ← dòng sao kê → hóa đơn.
 * $1 uuid[] khoản nợ.
 */
export const STATEMENT_INVOICES_SQL = `
SELECT DISTINCT da.debt_id AS "debtId", m.voucher_code AS "statementCode", i.id AS "invoiceId",
       concat_ws('-', nullif(i.serial_no, ''), i.invoice_no) AS "invoiceCode"
  FROM debt_allocations_garage da
  JOIN cashflow_vouchers_garage v ON v.id = da.voucher_id AND v.is_deleted = false
  JOIN cashflow_vouchers_management m ON m.id = v.cashflow_management_id AND m.is_deleted = false
  JOIN finance_netoff_allocations n ON n.source_id = m.id
   AND n.source_type = 'CASHFLOW' AND n.target_type = 'INVOICE'
   AND n.reversed_at IS NULL AND n.reversal_of_id IS NULL
  JOIN finance_invoices i ON i.id = n.target_id
 WHERE da.debt_id = ANY($1::uuid[]) AND da.reversed_at IS NULL AND da.reversal_of_id IS NULL
 ORDER BY 2, 4`;

/**
 * Hóa đơn cấn được vào một khoản nợ, xếp hóa đơn đã gắn vào phiếu lên trước, rồi khớp số tiền, khớp tên, gần ngày.
 * $1 chiều hóa đơn, $2 id phiếu, $3 số còn thiếu, $4 tên đối tượng, $5 mẫu chữ (null = không tìm),
 * $6 mẫu số tiền, $7 chi nhánh bắt buộc (null = mọi chi nhánh), $8 giới hạn, $9 bỏ qua.
 */
export const DEBT_INVOICE_CANDIDATES_SQL = `
SELECT i.id AS "invoiceId", concat_ws('-', nullif(i.serial_no, ''), i.invoice_no) AS code,
       to_char(i.invoice_date, 'YYYY-MM-DD') AS "issueDate", ${PARTNER} AS "partnerName",
       CASE i.direction WHEN 'OUT' THEN i.buyer_tax_code ELSE i.seller_tax_code END AS "taxCode",
       coalesce(i.total_amount, 0)::float8 AS "totalAmount", ${REMAINING}::float8 AS remaining,
       (l.id IS NOT NULL) AS "linkedToCase", count(*) OVER ()::int AS total
  FROM finance_invoices i
  LEFT JOIN ${INVOICE_DEBT_AGG_SQL} debt ON debt.invoice_id = i.id
  LEFT JOIN ${USED_AGG} used ON used.source_id = i.id
  LEFT JOIN case_invoice_links_garage l ON l.invoice_id = i.id AND l.case_id = $2::uuid
  JOIN cases_garage c ON c.id = $2::uuid
 WHERE i.is_deleted = false AND i.direction = $1::text
   AND ${REMAINING} > 0
   AND ${NOT_PENDING_ADJUSTMENT}
   AND ($7::uuid IS NULL OR $7::uuid = ANY(i.branch_ids))
   AND ($5::text IS NULL OR ${invoiceSearchCondition({ text: '$5', amount: '$6' }, [REMAINING])})
 ORDER BY (l.id IS NOT NULL) DESC,
          (abs(${REMAINING} - $3::numeric) <= 1) DESC,
          (lower(trim(coalesce(${PARTNER}, ''))) = lower(trim($4::text))) DESC,
          abs(i.invoice_date - coalesce(c.completed_at::date, c.created_at::date)),
          i.id
 LIMIT $8 OFFSET $9`;
