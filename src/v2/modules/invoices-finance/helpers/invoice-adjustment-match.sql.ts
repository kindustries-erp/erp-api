import {
  ACTIVE_ADJUSTMENT_LINKS_SQL,
  INVOICE_DEBT_AGG_SQL,
  invoiceAmountSql,
  invoiceDebtLateralSql,
  normalizedInvoiceNoSql,
} from '@/v2/core/data/invoices/helpers/invoice-effective-amount.sql';
import {
  countedTaxStatusSql,
  TAX_INVOICE_STATUS,
} from '@/v2/core/data/invoices/helpers/invoice-tax-status.helper';

/** Nơi duy nhất ghi bảng ghép hóa đơn điều chỉnh; đọc "còn lại" thì dùng `invoice-effective-amount.sql`. */

/** Hóa đơn tham gia ghép. Số kiểu float8 để driver trả về number. */
export interface MatchInvoiceRow {
  id: string;
  direction: string;
  invoice_no: string;
  serial_no: string | null;
  invoice_date: string;
  seller_tax_code: string | null;
  partner_tax_code: string | null;
  partner_name: string | null;
  tax_invoice_status: number | null;
  total_amount: number;
  adjustment_amount: number;
  adjustment_count: number;
  effective_amount: number;
  paid_amount: number;
  remaining_amount: number;
  linked: boolean;
}

/** Hóa đơn kèm nội dung để tìm số hóa đơn gốc và so dòng hàng. */
export interface MatchInvoiceTextRow extends MatchInvoiceRow {
  related_invoice_no: string | null;
  related_serial_no: string | null;
  description: string | null;
  lines: string[];
}

const AMOUNT = invoiceAmountSql({
  total: 'i.total_amount',
  status: 'i.tax_invoice_status',
  debt: 'debt',
});

const COLUMNS = `
       i.id, i.direction, i.invoice_no, i.serial_no,
       to_char(i.invoice_date, 'YYYY-MM-DD') AS invoice_date, i.seller_tax_code,
       CASE i.direction WHEN 'OUT' THEN i.buyer_tax_code ELSE i.seller_tax_code END AS partner_tax_code,
       CASE i.direction WHEN 'OUT' THEN coalesce(nullif(i.buyer_name, ''), i.buyer_personal_name)
            ELSE i.seller_name END AS partner_name,
       i.tax_invoice_status, coalesce(i.total_amount, 0)::float8 AS total_amount,
       ${AMOUNT.adjustment}::float8 AS adjustment_amount,
       coalesce(debt.adjustment_count, 0)::int AS adjustment_count,
       ${AMOUNT.effective}::float8 AS effective_amount, ${AMOUNT.paid}::float8 AS paid_amount,
       ${AMOUNT.remaining}::float8 AS remaining_amount, ${AMOUNT.linked} AS linked`;

const TEXT_COLUMNS = `${COLUMNS},
       i.related_invoice_no, i.related_serial_no, i.description,
       ARRAY(SELECT t.description FROM finance_invoice_items t
              WHERE t.invoice_id = i.id AND t.description IS NOT NULL
              ORDER BY t.line_no NULLS LAST, t.created_at, t.id) AS lines`;

const LIST_JOIN = `LEFT JOIN ${INVOICE_DEBT_AGG_SQL} debt ON debt.invoice_id = i.id`;
const ACTIVE = `i.is_deleted = false AND ${countedTaxStatusSql('i.tax_invoice_status')}`;

/** Hóa đơn điều chỉnh có tiền mà chưa ghép. $1 chiều hoặc null, $2 MST đối tác hoặc null. */
export const PENDING_ADJUSTMENTS_SQL = `
SELECT ${TEXT_COLUMNS}
  FROM finance_invoices i
  ${LIST_JOIN}
 WHERE ${ACTIVE} AND NOT (${AMOUNT.linked})
   AND coalesce(i.total_amount, 0) <> 0
   AND (i.tax_invoice_status = ${TAX_INVOICE_STATUS.ADJUSTMENT} OR i.total_amount < 0)
   AND ($1::text IS NULL OR i.direction = $1::text)
   AND ($2::text IS NULL OR i.seller_tax_code = $2::text OR i.buyer_tax_code = $2::text)
 ORDER BY i.invoice_date, i.invoice_no, i.id`;

/** Điều kiện chung của hóa đơn gốc nhận ghép. */
const CAN_BE_ORIGINAL = `${ACTIVE} AND NOT (${AMOUNT.linked}) AND coalesce(i.total_amount, 0) > 0`;

/**
 * Hóa đơn gốc có thể gợi ý: được hóa đơn điều chỉnh nêu số, hoặc Cổng thuế báo "bị điều chỉnh" mà chưa ghép.
 * $1 chiều[], $2 MST người bán[] (cùng thứ tự), $3 số hóa đơn đã bỏ số 0 đầu[].
 */
export const ORIGINALS_FOR_PENDING_SQL = `
SELECT ${TEXT_COLUMNS}
  FROM finance_invoices i
  ${LIST_JOIN}
 WHERE ${CAN_BE_ORIGINAL}
   AND (i.direction, coalesce(i.seller_tax_code, '')) IN (SELECT * FROM unnest($1::text[], $2::text[]))
   AND (i.invoice_no_normalized = ANY($3::text[])
     OR (i.tax_invoice_status = ${TAX_INVOICE_STATUS.ADJUSTED} AND coalesce(debt.adjustment_count, 0) = 0))
 ORDER BY i.invoice_date DESC, i.invoice_no, i.id`;

/**
 * Tìm hóa đơn gốc cho một hóa đơn điều chỉnh. $1 id hóa đơn điều chỉnh, $2 mẫu ILIKE hoặc null, $3 giới hạn.
 * Thứ tự: đúng số được nêu, cùng đối tác, cùng số tiền, gần ngày nhất.
 */
export const ORIGINAL_CANDIDATES_SQL = `
SELECT ${COLUMNS}
  FROM finance_invoices i
  JOIN finance_invoices a ON a.id = $1::uuid AND a.is_deleted = false
  ${LIST_JOIN}
 WHERE ${CAN_BE_ORIGINAL}
   AND i.id <> a.id AND i.direction = a.direction
   AND i.seller_tax_code IS NOT DISTINCT FROM a.seller_tax_code
   AND i.invoice_date <= a.invoice_date
   AND ${AMOUNT.effective} + coalesce(a.total_amount, 0) >= -0.005
   AND ($2::text IS NULL OR concat_ws('-', nullif(i.serial_no, ''), i.invoice_no) ILIKE $2::text
     OR i.buyer_name ILIKE $2::text OR i.buyer_personal_name ILIKE $2::text OR i.buyer_tax_code ILIKE $2::text)
 ORDER BY (i.invoice_no_normalized = ${normalizedInvoiceNoSql('a.related_invoice_no')}) IS TRUE DESC,
          (i.buyer_tax_code IS NOT DISTINCT FROM a.buyer_tax_code) DESC,
          (i.total_amount = -a.total_amount) DESC, i.invoice_date DESC, i.id
 LIMIT $3::int`;

/** Khóa hóa đơn theo thứ tự id, cùng thứ tự với cấn trừ. $1 uuid[]. */
export const LOCK_MATCH_INVOICES_SQL = `
SELECT i.id FROM finance_invoices i WHERE i.id = ANY($1::uuid[]) ORDER BY i.id FOR UPDATE`;

/** Đọc sau khi đã khóa, để thấy lần ghép và cấn trừ vừa commit. $1 uuid[]. */
export const MATCH_INVOICES_SQL = `
SELECT ${COLUMNS}
  FROM finance_invoices i
  LEFT JOIN LATERAL ${invoiceDebtLateralSql('i.id')} debt ON true
 WHERE i.id = ANY($1::uuid[]) AND i.is_deleted = false`;

/**
 * $1 gốc[], $2 điều chỉnh[], $3 căn cứ[], $4 người ghép, $5 ghi chú. `offset_amount` là số lúc ghép để đối
 * chiếu (dương khi giảm, như dữ liệu V1); số dùng tính công nợ luôn đọc từ hóa đơn điều chỉnh.
 */
export const INSERT_MATCHES_SQL = `
INSERT INTO finance_invoice_adjustments
       (original_invoice_id, adjusting_invoice_id, offset_amount, offset_type, match_basis, actor_id, notes)
SELECT p.original_id, p.adjusting_id, -j.total_amount,
       CASE WHEN j.total_amount < 0 THEN 'REDUCTION' ELSE 'INCREASE' END, p.basis, $4::uuid, $5::text
  FROM unnest($1::uuid[], $2::uuid[], $3::text[]) AS p(original_id, adjusting_id, basis)
  JOIN finance_invoices j ON j.id = p.adjusting_id
RETURNING id, original_invoice_id, adjusting_invoice_id`;

/**
 * Dọn lần ghép cũ đã mất hiệu lực (hóa đơn gốc bị thay thế, hủy hoặc xóa) để hóa đơn điều chỉnh ghép lại được.
 * Chỉ chạy sau khi đã khóa và kiểm không hóa đơn nào còn ghép. $1 điều chỉnh[], $2 người ghép lại.
 */
export const RELEASE_INACTIVE_MATCHES_SQL = `
UPDATE finance_invoice_adjustments l
   SET is_deleted = true, deleted_at = now(), deleted_by = $2::uuid, updated_at = now(),
       delete_reason = 'Hóa đơn gốc hết hiệu lực, đã ghép lại'
 WHERE l.adjusting_invoice_id = ANY($1::uuid[]) AND l.is_deleted = false
   AND NOT EXISTS (SELECT 1 FROM ${ACTIVE_ADJUSTMENT_LINKS_SQL} k WHERE k.link_id = l.id)`;

/** Một lần ghép chưa bỏ. $1 id. */
export const FIND_MATCH_SQL = `
SELECT id, original_invoice_id, adjusting_invoice_id
  FROM finance_invoice_adjustments WHERE id = $1::uuid AND is_deleted = false`;

/** $1 id, $2 người bỏ ghép, $3 lý do. Không trả dòng nào nghĩa là người khác đã bỏ trước. */
export const CANCEL_MATCH_SQL = `
UPDATE finance_invoice_adjustments
   SET is_deleted = true, deleted_at = now(), deleted_by = $2::uuid, delete_reason = $3::text, updated_at = now()
 WHERE id = $1::uuid AND is_deleted = false
RETURNING id`;

/** Các lần ghép có hiệu lực mà một trong các hóa đơn tham gia. $1 uuid[]. */
export const MATCHES_OF_INVOICES_SQL = `
SELECT k.link_id AS "matchId", k.original_invoice_id AS "originalId", k.adjusting_invoice_id AS "adjustingId"
  FROM ${ACTIVE_ADJUSTMENT_LINKS_SQL} k
 WHERE k.original_invoice_id = ANY($1::uuid[]) OR k.adjusting_invoice_id = ANY($1::uuid[])`;

/** Hóa đơn điều chỉnh đã ghép vào một hóa đơn gốc, theo ngày. $1 id hóa đơn gốc. */
export const ADJUSTMENTS_OF_ORIGINAL_SQL = `
SELECT j.id, j.invoice_no, j.serial_no, to_char(j.invoice_date, 'YYYY-MM-DD') AS invoice_date,
       j.pre_vat_amount, k.amount AS total_amount
  FROM ${ACTIVE_ADJUSTMENT_LINKS_SQL} k
  JOIN finance_invoices j ON j.id = k.adjusting_invoice_id
 WHERE k.original_invoice_id = $1::uuid
 ORDER BY j.invoice_date, j.invoice_no, j.id`;
