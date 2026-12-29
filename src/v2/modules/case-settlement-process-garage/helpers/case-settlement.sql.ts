import {
  INVOICE_DEBT_JOIN,
  INVOICE_REMAINING,
  NETOFF_INVOICE_COLUMNS,
} from '@/v2/modules/netoff-flow-finance/helpers/netoff-flow.sql';

import { LEGACY_STATEMENT_VOUCHER } from './legacy-statement-voucher.sql';

const LIVE = (alias: string) =>
  `${alias}.reversed_at IS NULL AND ${alias}.reversal_of_id IS NULL`;

/** Phiếu thu chi còn hiệu lực. */
const LIVE_VOUCHER = `v.is_deleted = false AND v.status <> 'CANCELLED'`;

/** Một khoản nợ và phiếu dịch vụ của nó. Số còn nợ đọc lại sau khi khóa phiếu dịch vụ. $1 id khoản. */
export const SETTLEMENT_DEBT_SQL = `
SELECT d.id, d.case_id AS "caseId", d.direction, d.party_type AS "partyType", d.party_key AS "partyKey",
       coalesce(nullif(d.party_name, ''), d.party_code) AS "partyName",
       d.balance_amount::float8 AS outstanding,
       (d.is_deleted = false AND d.status <> 'VOID' AND d.excluded = false) AS active,
       c.license_plate AS "licensePlate"
  FROM debts_garage d
  JOIN cases_garage c ON c.id = d.case_id
 WHERE d.id = $1::uuid`;

/**
 * Tiền các phiếu thu chi trả cho khoản nợ. $1 uuid[] khoản, $2 uuid[] dòng tiền: lấy thêm mọi khoản dùng chung
 * các dòng này để biết phần của ai.
 */
export const SETTLEMENT_CASH_SQL = `
SELECT da.debt_id AS "debtId", v.id AS "voucherId", v.cashflow_management_id AS "lineId",
       to_char(coalesce(m.trans_date, v.trans_date), 'YYYY-MM-DD') AS date, sum(da.amount)::float8 AS amount
  FROM debt_allocations_garage da
  JOIN cashflow_vouchers_garage v ON v.id = da.voucher_id
  LEFT JOIN cashflow_vouchers_management m ON m.id = v.cashflow_management_id
 WHERE ${LIVE('da')} AND ${LIVE_VOUCHER}
   AND (da.debt_id = ANY($1::uuid[]) OR v.cashflow_management_id = ANY($2::uuid[]))
 GROUP BY 1, 2, 3, 4`;

/** Hóa đơn cấn vào các khoản nợ. $1 uuid[] khoản. */
export const SETTLEMENT_INVOICES_SQL = `
SELECT a.id AS "allocationId", a.target_id AS "debtId", a.source_id AS "invoiceId",
       to_char(i.invoice_date, 'YYYY-MM-DD') AS date, a.amount::float8 AS amount
  FROM finance_netoff_allocations a
  JOIN finance_invoices i ON i.id = a.source_id
 WHERE a.source_type = 'INVOICE' AND a.target_type = 'GARAGE_DEBT' AND ${LIVE('a')}
   AND a.target_id = ANY($1::uuid[])
 ORDER BY a.created_at, a.id`;

/** Dòng cấn sao kê với hóa đơn. $1 uuid[] dòng tiền, $2 uuid[] hóa đơn. */
export const SETTLEMENT_NETTINGS_SQL = `
SELECT a.id, a.source_id AS "lineId", a.target_id AS "invoiceId", a.amount::float8 AS amount
  FROM finance_netoff_allocations a
 WHERE a.source_type = 'CASHFLOW' AND a.target_type = 'INVOICE' AND ${LIVE('a')}
   AND a.source_id = ANY($1::uuid[]) AND a.target_id = ANY($2::uuid[])
 ORDER BY a.created_at, a.id`;

/** Dòng tiền và phần chưa cấn hóa đơn. $1 uuid[]. */
export const SETTLEMENT_LINES_SQL = `
SELECT m.id, m.voucher_code AS code, m.source_type AS "sourceType",
       (coalesce(m.amount, 0) - coalesce((SELECT sum(a.amount) FROM finance_netoff_allocations a
          WHERE a.source_type = 'CASHFLOW' AND a.source_id = m.id AND a.pool = 'INVOICE' AND ${LIVE('a')}), 0))::float8 AS "left"
  FROM cashflow_vouchers_management m
 WHERE m.id = ANY($1::uuid[]) AND m.is_deleted = false
 ORDER BY m.id`;

/** Như trên và khóa theo id. Gọi trước khi khóa hóa đơn. */
export const LOCK_SETTLEMENT_LINES_SQL = `${SETTLEMENT_LINES_SQL}
   FOR UPDATE OF m`;

/** Mọi khoản nợ của các phiếu dịch vụ. $1 uuid[]. */
export const CASE_DEBT_IDS_SQL = `
SELECT d.id FROM debts_garage d WHERE d.case_id = ANY($1::uuid[]) ORDER BY d.id`;

/** Phiếu dịch vụ của các khoản nợ. $1 uuid[]. */
export const DEBT_CASE_IDS_SQL = `
SELECT DISTINCT d.case_id AS "caseId" FROM debts_garage d
 WHERE d.id = ANY($1::uuid[]) AND d.case_id IS NOT NULL`;

/** Hóa đơn và phần chưa cấn với tiền. $1 uuid[]. */
export const SETTLEMENT_INVOICE_ROOM_SQL = `
SELECT ${NETOFF_INVOICE_COLUMNS}, to_char(i.invoice_date, 'YYYY-MM-DD') AS date,
       ${INVOICE_REMAINING}::float8 AS "left"
  FROM finance_invoices i
  ${INVOICE_DEBT_JOIN}
 WHERE i.id = ANY($1::uuid[])`;

/**
 * Điều kiện dùng dòng tiền để thanh toán. $1 uuid[] dòng tiền, $2 phiếu đang xét (không tính chính nó).
 * `legacyVoucherCode`: phiếu garage chỉ gắn dòng này ở V1 (cùng id phiếu), chưa có ở V2.
 */
export const SETTLEMENT_STATEMENTS_SQL = `
SELECT m.id, m.voucher_code AS code, to_char(m.trans_date, 'YYYY-MM-DD') AS date, m.source_type AS "sourceType",
       (coalesce(m.cashflow_purpose, '') = 'INTERNAL_TRANSFER') AS "isInternal",
       ${LEGACY_STATEMENT_VOUCHER} AS "legacyVoucherCode"
  FROM cashflow_vouchers_management m
 WHERE m.id = ANY($1::uuid[]) AND m.is_deleted = false`;

/** Số tiền của một phiếu thu chi. $1 uuid. */
export const SETTLEMENT_VOUCHER_AMOUNT_SQL = `
SELECT v.amount::float8 AS amount FROM cashflow_vouchers_garage v WHERE v.id = $1::uuid`;

/** Phiếu thu chi trả cho từng khoản của phiếu dịch vụ. $1 id phiếu dịch vụ. */
export const CASE_SETTLEMENT_VOUCHERS_SQL = `
SELECT da.debt_id AS "debtId", v.id, v.voucher_code AS code, to_char(v.trans_date, 'YYYY-MM-DD') AS date,
       v.payment_method AS "paymentMethod", v.amount::float8 AS "voucherAmount",
       sum(da.amount)::float8 AS amount,
       (SELECT count(DISTINCT o.debt_id) FROM debt_allocations_garage o
         WHERE o.voucher_id = v.id AND o.debt_id <> da.debt_id AND ${LIVE('o')})::int AS "otherDebts",
       m.id AS "lineId", m.voucher_code AS "lineCode", m.source_type AS "lineSource",
       to_char(m.trans_date, 'YYYY-MM-DD') AS "lineDate"
  FROM debts_garage d
  JOIN debt_allocations_garage da ON da.debt_id = d.id AND ${LIVE('da')}
  JOIN cashflow_vouchers_garage v ON v.id = da.voucher_id AND ${LIVE_VOUCHER}
  LEFT JOIN cashflow_vouchers_management m ON m.id = v.cashflow_management_id AND m.is_deleted = false
 WHERE d.case_id = $1::uuid
 GROUP BY da.debt_id, v.id, m.id
 ORDER BY v.trans_date, v.voucher_code`;
