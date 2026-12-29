import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import {
  countedTaxStatusSql,
  TAX_INVOICE_STATUS,
} from '@/v2/core/data/invoices/helpers/invoice-tax-status.helper';
import {
  ACTIVE_ADJUSTMENT_LINKS_SQL,
  relatedOriginalExistsSql,
} from '@/v2/core/data/invoices/helpers/invoice-effective-amount.sql';
import { AMOUNT_TOLERANCE } from '@/v2/modules/debt-invoices-garage/rules/debt-invoices.rules';

/*
 * Tình trạng hóa đơn của khoản nợ garage. Bí danh `d` = `debts_garage`, `cg` = `cases_garage`.
 * Tính trên từng khoản rồi mới cộng: hóa đơn dư của khoản này không bù khoản khác. Hóa đơn không làm giảm
 * công nợ. Cùng quy tắc với `debt-invoices-garage/rules/debt-invoices.rules.ts` (tab Tài chính của phiếu).
 */

export const DEBT_INVOICE_STATUSES = [
  'REVIEW',
  'NOT_REQUIRED',
  'FULL',
  'PARTIAL',
  'LINKED',
  'NONE',
] as const;
export type DebtInvoiceCoverageStatus = (typeof DEBT_INVOICE_STATUSES)[number];

/** Hóa đơn đã cấn nay không dùng được nữa, cùng điều kiện với `invoiceNetoffBlockedReason`. */
const UNUSABLE_INVOICE = `(i.is_deleted OR NOT (${countedTaxStatusSql('i.tax_invoice_status')})
      OR COALESCE(i.total_amount, 0) < 0
      OR EXISTS (SELECT 1 FROM ${ACTIVE_ADJUSTMENT_LINKS_SQL} k WHERE k.adjusting_invoice_id = i.id)
      OR (COALESCE(i.tax_invoice_status, 0) = ${TAX_INVOICE_STATUS.ADJUSTMENT} AND ${relatedOriginalExistsSql('i')}))`;

/** Một dòng mỗi khoản nợ, để nối vào sổ nợ không nhân dòng tiền. */
const INVOICED_BY_DEBT = `(SELECT a.target_id AS debt_id, SUM(a.amount) AS amount, BOOL_OR(${UNUSABLE_INVOICE}) AS unusable
     FROM finance_netoff_allocations a JOIN finance_invoices i ON i.id = a.source_id
    WHERE a.source_type = 'INVOICE' AND a.target_type = 'GARAGE_DEBT'
      AND a.reversed_at IS NULL AND a.reversal_of_id IS NULL
    GROUP BY a.target_id)`;

/** Một dòng mỗi phiếu: có hóa đơn đầu ra, đầu vào còn dư mà chưa cấn hết vào khoản nợ nào. */
const LINKED_BY_CASE = `(SELECT l.case_id, BOOL_OR(i.direction = 'OUT') AS has_out, BOOL_OR(i.direction = 'IN') AS has_in
     FROM case_invoice_links_garage l
     JOIN finance_invoices i ON i.id = l.invoice_id AND i.is_deleted = false
      AND ${countedTaxStatusSql('i.tax_invoice_status')}
     LEFT JOIN (SELECT a.source_id, SUM(a.amount) AS amount FROM finance_netoff_allocations a
                 WHERE a.source_type = 'INVOICE' AND a.target_type = 'GARAGE_DEBT'
                   AND a.reversed_at IS NULL AND a.reversal_of_id IS NULL
                 GROUP BY a.source_id) used ON used.source_id = i.id
    WHERE COALESCE(i.total_amount, 0) - COALESCE(used.amount, 0) > ${AMOUNT_TOLERANCE}
    GROUP BY l.case_id)`;

const ORIGINAL = 'GREATEST(d.original_amount, 0)';
const ALLOCATED = 'COALESCE(di.amount, 0)';

/** Phiếu có xuất hóa đơn cho khách, cùng điều kiện với `caseIssuesInvoice`. */
const ISSUES_INVOICE = `COALESCE(cg.quote_detail->>'hasVatInvoice' = 'true' OR cg.quote_detail->>'wantsInvoice' = 'true', false)`;

/** Khoản cần hóa đơn: đã cấn thì luôn tính; hoa hồng và vật tư kho (NCC không có `party_key`) thì không. */
const NEEDS_INVOICE = `(${ALLOCATED} > 0
      OR (d.direction = 'RECEIVABLE' AND ${ISSUES_INVOICE})
      OR (d.direction = 'PAYABLE' AND d.party_type = 'SUPPLIER' AND COALESCE(d.party_key, '') <> ''))`;

const REQUIRED = `(CASE WHEN ${NEEDS_INVOICE} THEN ${ORIGINAL} ELSE 0 END)`;
const INVOICED = `LEAST(${ALLOCATED}, ${ORIGINAL})`;
const MISSING = `(CASE WHEN ${REQUIRED} - ${INVOICED} > ${AMOUNT_TOLERANCE} THEN ${REQUIRED} - ${INVOICED} ELSE 0 END)`;
const REVIEW = `(${ALLOCATED} > 0 AND (COALESCE(di.unusable, false) OR ${ALLOCATED} > d.original_amount + ${AMOUNT_TOLERANCE}))`;
const LINKED = `(${MISSING} > 0 AND COALESCE(CASE d.direction WHEN 'RECEIVABLE' THEN li.has_out ELSE li.has_in END, false))`;

const sum = (sql: string) => `COALESCE(SUM(${sql}), 0)`;

const STATUS = `CASE WHEN BOOL_OR(${REVIEW}) THEN 'REVIEW'
      WHEN ${sum(REQUIRED)} = 0 THEN 'NOT_REQUIRED'
      WHEN ${sum(MISSING)} = 0 THEN 'FULL'
      WHEN ${sum(INVOICED)} > 0 THEN 'PARTIAL'
      WHEN BOOL_OR(${LINKED}) THEN 'LINKED'
      ELSE 'NONE' END`;

/**
 * Thêm bốn cột hóa đơn vào truy vấn đã gộp. Không được xem hóa đơn thì các cột là NULL và không nối bảng nào,
 * nên câu truy vấn luôn hợp lệ mà không lộ số.
 */
export function invoiceCoverageColumns(
  sub: SelectQueryBuilder<ObjectLiteral>,
  visible: boolean | undefined,
): void {
  const pick = (sql: string, type: string) =>
    visible ? `(${sql})::${type}` : `NULL::${type}`;
  sub
    .addSelect(pick(sum(REQUIRED), 'numeric'), 'invoice_required')
    .addSelect(pick(sum(INVOICED), 'numeric'), 'invoiced_amount')
    .addSelect(pick(sum(MISSING), 'numeric'), 'invoice_missing')
    .addSelect(pick(STATUS, 'text'), 'invoice_status');
  if (!visible) return;
  sub
    .leftJoin(INVOICED_BY_DEBT, 'di', 'di.debt_id = d.id')
    .leftJoin(LINKED_BY_CASE, 'li', 'li.case_id = d.case_id');
}
