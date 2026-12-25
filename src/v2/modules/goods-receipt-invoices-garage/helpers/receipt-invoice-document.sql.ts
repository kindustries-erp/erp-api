import {
  countedTaxStatusSql,
  TAX_INVOICE_STATUS,
} from '@/v2/core/data/invoices/helpers/invoice-tax-status.helper';

/** Hóa đơn mua (`inv`) còn hiệu lực, không phải hóa đơn điều chỉnh. */
const LIVE_PURCHASE_SQL = `
  inv."direction" = 'IN' AND inv."is_deleted" = false AND ${countedTaxStatusSql('inv."tax_invoice_status"')}
  AND COALESCE(inv."tax_invoice_status", 0) <> ${TAX_INVOICE_STATUS.ADJUSTMENT}`;

const HEADER = `
  SELECT inv."id" AS "invoiceId", inv."invoice_no" AS "invoiceNo", inv."invoice_date"::text AS "invoiceDate",
         inv."seller_name" AS "supplierName", NULLIF(TRIM(inv."seller_tax_code"), '') AS "taxCode",
         COALESCE(inv."pre_vat_amount", 0)::float8 AS "amount"
    FROM "finance_invoices" inv`;

/** Số hóa đơn xét tối đa cho một phiếu; nhiều hơn thì tìm theo số hóa đơn. */
export const DOCUMENT_INVOICE_LIMIT = 200;

/**
 * Hóa đơn chọn được cho một phiếu nhập, gần ngày nhập nhất trước. `$1` mã số thuế nhà cung cấp, `$2` hóa đơn gắn ở đơn
 * mua, `$3` ngày nhập, `$4` mẫu tìm số hóa đơn. Một bên thiếu mã số thuế thì phải tìm theo số mới hiện.
 */
export const INVOICES_OF_RECEIPT_SQL = `${HEADER}
   WHERE ${LIVE_PURCHASE_SQL}
     AND (NULLIF(TRIM(inv."seller_tax_code"), '') = $1::text OR inv."id" = $2::uuid
          OR ($4::text IS NOT NULL AND ($1::text IS NULL OR NULLIF(TRIM(inv."seller_tax_code"), '') IS NULL)))
     AND ($4::text IS NULL OR inv."invoice_no" ILIKE $4::text)
   ORDER BY (inv."id" = $2::uuid) DESC NULLS LAST, ABS(inv."invoice_date" - $3::date), inv."invoice_no"
   LIMIT ${DOCUMENT_INVOICE_LIMIT}`;

export const PURCHASE_INVOICE_SQL = `${HEADER} WHERE ${LIVE_PURCHASE_SQL} AND inv."id" = $1`;

/** `$1` danh sách hóa đơn: các dòng có số lượng, trừ dòng kế toán đã bỏ qua, kèm số còn khớp được. */
export const LINES_OF_INVOICES_SQL = `
  SELECT ii."invoice_id" AS "invoiceId", ii."id" AS "invoiceItemId", ii."description" AS "name", ii."unit",
         ii."item_code" AS "printedCode", l."item_code" AS "itemCode",
         ii."quantity"::float8 AS "qty", ii."unit_price" AS "rawPrice", ii."pre_vat_amount" AS "rawAmount",
         GREATEST(ii."quantity"
           - CASE WHEN l."offset_posting_id" IS NULL THEN 0 ELSE COALESCE(l."offset_qty", 0) END
           - COALESCE((SELECT SUM(x."qty") FROM "goods_receipt_invoice_matches_garage" x
                        WHERE x."link_id" = l."id" AND x."removed_at" IS NULL), 0), 0)::float8 AS "openQty"
    FROM "finance_invoice_items" ii
    LEFT JOIN "invoice_item_links_garage" l ON l."invoice_item_id" = ii."id"
   WHERE ii."invoice_id" = ANY($1::uuid[]) AND COALESCE(ii."quantity", 0) > 0
     AND COALESCE(l."status", 'PENDING') <> 'IGNORED'
   ORDER BY ii."line_no" NULLS LAST, ii."id"`;

/** `$1` dòng hóa đơn, `$2` dòng phiếu nhập: liên kết của dòng hóa đơn và số từng cặp đang khớp. */
export const LINKS_WITH_PAIRS_SQL = `
  SELECT l."id" AS "linkId", l."invoice_item_id" AS "invoiceItemId", x."receipt_line_id" AS "receiptLineId",
         x."qty"::float8 AS "qty"
    FROM "invoice_item_links_garage" l
    LEFT JOIN "goods_receipt_invoice_matches_garage" x
      ON x."link_id" = l."id" AND x."removed_at" IS NULL AND x."receipt_line_id" = ANY($2::uuid[])
   WHERE l."invoice_item_id" = ANY($1::uuid[])`;

/** `$1` phiếu nhập, `$2` hóa đơn: các cặp đang khớp giữa hai chứng từ. */
export const PAIRS_OF_DOCUMENTS_SQL = `
  SELECT x."id" FROM "goods_receipt_invoice_matches_garage" x
    JOIN "invoice_item_links_garage" l ON l."id" = x."link_id"
    JOIN "goods_receipt_lines_garage" rl ON rl."id" = x."receipt_line_id"
   WHERE x."removed_at" IS NULL AND rl."garage_goods_receipt_id" = $1 AND l."invoice_id" = $2
   ORDER BY x."id"`;
