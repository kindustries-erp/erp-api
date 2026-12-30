import type { KeywordConditionBuilder } from '@/common/utils/query-builder.util';
import { invoiceSearchTerms } from '@/v2/core/data/invoices';

/** Số hóa đơn kèm ký hiệu, vd. `C26T-45`; không có ký hiệu thì chỉ còn số. */
const INVOICE_LABEL = `concat_ws('-', nullif(ni.serial_no, ''), ni.invoice_no)`;

/**
 * Id dòng tiền gắn với hóa đơn thỏa `condition` (alias `ni`): link tra cứu còn hiệu lực ∪ cấn trừ
 * chưa đảo, cùng nguồn với cột Hóa đơn của danh sách.
 */
export const voucherIdsByInvoiceSql = (condition: string): string => `
  SELECT nl.cashflow_voucher_id
    FROM cashflow_invoice_links nl JOIN finance_invoices ni ON ni.id = nl.invoice_id
   WHERE nl.is_deleted = false AND (${condition})
  UNION
  SELECT na.source_id
    FROM finance_netoff_allocations na JOIN finance_invoices ni ON ni.id = na.target_id
   WHERE na.source_type = 'CASHFLOW' AND na.target_type = 'INVOICE'
     AND na.reversed_at IS NULL AND na.reversal_of_id IS NULL AND (${condition})`;

/** So đúng số hóa đơn: có hoặc không kèm ký hiệu. */
export const invoiceEqualsSql = (param: string): string =>
  `lower(${INVOICE_LABEL}) = lower(:${param}) OR lower(ni.invoice_no) = lower(:${param})`;

/** Bỏ dấu +/− người dùng chép từ cột Số tiền. */
const unsigned = (raw: string) => raw.trim().replace(/^[+\-−]\s*/, '');

/**
 * Tìm dòng tiền (alias `v`) theo số tiền và số hóa đơn đã gắn. Từ khóa thường so kiểu chứa,
 * từ khóa trong ngoặc kép so đúng bằng. Không có chữ số thì không áp dụng.
 */
export const cashflowNumberCondition: KeywordConditionBuilder = (
  { raw, isExact },
  prefix,
) => {
  if (!/\d/.test(raw)) return null;
  const invoice = `${prefix}_inv`;
  const amount = `${prefix}_amt`;
  const terms = invoiceSearchTerms(raw);
  const digits = invoiceSearchTerms(unsigned(raw)).amount;
  const conditions = [
    `v.id IN (${voucherIdsByInvoiceSql(
      isExact
        ? invoiceEqualsSql(invoice)
        : `${INVOICE_LABEL} ILIKE :${invoice}`,
    )})`,
  ];
  const params: Record<string, unknown> = {
    [invoice]: isExact ? raw.trim() : terms.text,
  };
  if (digits) {
    conditions.push(
      `CAST(CAST(trunc(v.amount) AS bigint) AS text) LIKE :${amount}`,
    );
    params[amount] = isExact ? digits.replace(/%/g, '') : digits;
  }
  return { sql: `(${conditions.join(' OR ')})`, params };
};
