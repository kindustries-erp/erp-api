import { findRelatedInvoiceInTexts } from '@/v2/core/engines/einvoice-gdt/helpers/related-invoice-text.helper';

/** Hóa đơn thay thế (2), điều chỉnh (3) chưa có số hóa đơn gốc, kèm nội dung để đọc. */
export const MISSING_RELATED_SQL = `
SELECT i.id, i.direction, i.invoice_no, i.serial_no, i.tax_invoice_status, i.description,
       ARRAY(SELECT t.description FROM finance_invoice_items t
              WHERE t.invoice_id = i.id AND t.description IS NOT NULL
              ORDER BY t.line_no NULLS LAST, t.created_at, t.id) AS lines
  FROM finance_invoices i
 WHERE i.is_deleted = false AND i.tax_invoice_status IN (2, 3)
   AND coalesce(i.related_invoice_no, '') = ''
 ORDER BY i.invoice_date, i.invoice_no, i.id`;

/** Chỉ điền ô còn trống, nên chạy lại hoặc chạy cùng lúc với đồng bộ không ghi đè. $1 id, $2 số, $3 ký hiệu. */
export const FILL_RELATED_SQL = `
UPDATE finance_invoices
   SET related_invoice_no = $2::text, related_serial_no = $3::text, updated_at = now()
 WHERE id = $1::uuid AND is_deleted = false AND coalesce(related_invoice_no, '') = ''
RETURNING id`;

export interface MissingRelatedRow {
  id: string;
  direction: string;
  invoice_no: string;
  serial_no: string | null;
  tax_invoice_status: number;
  description: string | null;
  lines: string[];
}

export interface RelatedFill {
  id: string;
  invoiceNo: string;
  relatedInvoiceNo: string;
  relatedSerialNo: string;
}

/** Hóa đơn nêu rõ số và ký hiệu hóa đơn gốc; bỏ qua khi câu trỏ về chính hóa đơn đó. */
export function planRelatedFills(rows: MissingRelatedRow[]): RelatedFill[] {
  return rows.flatMap((row) => {
    const found = findRelatedInvoiceInTexts([row.description, ...row.lines]);
    if (!found) return [];
    if (found.invoiceNo === row.invoice_no && found.serialNo === row.serial_no)
      return [];
    return {
      id: row.id,
      invoiceNo: row.invoice_no,
      relatedInvoiceNo: found.invoiceNo,
      relatedSerialNo: found.serialNo,
    };
  });
}
