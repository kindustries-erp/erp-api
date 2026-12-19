import { CASE_SETTLEMENT_LINES_SQL } from '@/v2/modules/cases-garage/helpers/case-voucher-lines.sql';

/** Câu đọc phiếu dịch vụ cho sơ đồ chứng từ liên kết (chỉ bảng V2). */

const CASE_COLUMNS = `c.id, c.case_code AS "caseCode", c.license_plate AS "licensePlate",
  COALESCE(c.customer_name, c.customer_code) AS "customerName", c.status, c.status_name AS "statusName",
  c.kgara_status_code AS "kgaraStatusCode", c.external_id AS "externalId",
  to_char(c.issued_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS "issuedOn"`;

const ACTIVE_CASE = `c.is_deleted = false AND c.external_deleted_at IS NULL`;

export interface CaseGraphRow {
  id: string;
  caseCode: string | null;
  licensePlate: string | null;
  customerName: string | null;
  status: string;
  statusName: string | null;
  kgaraStatusCode: number | null;
  externalId: string | null;
  issuedOn: string | null;
}

export const GRAPH_CASE_SQL = `SELECT ${CASE_COLUMNS} FROM cases_garage c WHERE c.id = $1 AND ${ACTIVE_CASE}`;

/**
 * Hóa đơn ghi số đơn trùng mã phiếu. Mã có ở nhiều phiếu thì không dò theo mã (không biết của phiếu nào),
 * chỉ nhận liên kết gắn trực tiếp. Phải chặn số đơn NULL trước, nếu không câu con chạy lại ở từng hóa đơn.
 */
const MATCHED_BY_CODE = `(i.settlement_order IS NOT NULL AND NULLIF(btrim(c.case_code), '') IS NOT NULL
    AND upper(btrim(i.settlement_order)) = upper(btrim(c.case_code))
    AND NOT EXISTS (SELECT 1 FROM cases_garage o WHERE o.id <> c.id AND o.is_deleted = false
      AND upper(btrim(o.case_code)) = upper(btrim(c.case_code))))`;

/** Hóa đơn của phiếu $1. */
export const GRAPH_CASE_INVOICE_IDS_SQL = `SELECT i.id
  FROM cases_garage c
  JOIN finance_invoices i ON i.is_deleted = false
  LEFT JOIN case_invoice_links_garage l ON l.case_id = c.id AND l.invoice_id = i.id
  WHERE c.id = $1 AND (l.id IS NOT NULL OR ${MATCHED_BY_CODE})
  ORDER BY i.invoice_date, i.id`;

/** Phiếu dịch vụ của hóa đơn $1. */
export const GRAPH_INVOICE_CASES_SQL = `SELECT ${CASE_COLUMNS}
  FROM finance_invoices i
  JOIN cases_garage c ON ${ACTIVE_CASE}
  LEFT JOIN case_invoice_links_garage l ON l.case_id = c.id AND l.invoice_id = i.id
  WHERE i.id = $1 AND i.is_deleted = false AND (l.id IS NOT NULL OR ${MATCHED_BY_CODE})
  ORDER BY c.case_code, c.id`;

export type TransactionCaseRow = CaseGraphRow & {
  amount: string;
  isReceipt: boolean;
};

/** Phiếu dịch vụ có phiếu thu chi nối với dòng tiền $1. */
export const GRAPH_TRANSACTION_CASES_SQL = `SELECT ${CASE_COLUMNS}, s.amount, s.is_receipt AS "isReceipt"
  FROM (
    SELECT x.case_id, SUM(x.amount) AS amount, BOOL_OR(x.settlement_type = 'RECEIPT') AS is_receipt
    FROM ${CASE_SETTLEMENT_LINES_SQL} x
    WHERE x.cashflow_management_id = $1
    GROUP BY x.case_id
  ) s
  JOIN cases_garage c ON c.id = s.case_id AND ${ACTIVE_CASE}
  ORDER BY c.case_code, c.id`;
