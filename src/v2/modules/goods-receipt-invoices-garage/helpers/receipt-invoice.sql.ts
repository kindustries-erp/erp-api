import {
  countedTaxStatusSql,
  TAX_INVOICE_STATUS,
} from '@/v2/core/data/invoices/helpers/invoice-tax-status.helper';

/**
 * SQL của việc khớp phiếu nhập chờ hóa đơn với dòng hóa đơn mua. Tham số `where` là điều kiện viết sẵn trong code,
 * không nhận giá trị từ client. Số đã khớp chỉ tính cặp chưa bị gỡ (`removed_at` null).
 */

/** Dòng hóa đơn (`l`, `inv`) khớp được với phiếu nhập: hóa đơn mua còn hiệu lực, đã ghép mã hàng. */
export const LIVE_LINK_SQL = `
  l."direction" = 'IN' AND l."status" IN ('MATCHED', 'SHORT', 'POSTED') AND l."item_code" IS NOT NULL
  AND inv."is_deleted" = false AND ${countedTaxStatusSql('inv."tax_invoice_status"')}
  AND COALESCE(inv."tax_invoice_status", 0) <> ${TAX_INVOICE_STATUS.ADJUSTMENT}`;

/** Dòng phiếu nhập (`rl`, `r`) thuộc diện chờ hóa đơn: đã ghi sổ, không khai "Không", chưa chốt. */
export const WAITING_LINE_SQL = `
  r."is_deleted" = false AND r."status" = 'POSTED' AND rl."has_invoice" IS DISTINCT FROM false
  AND NOT EXISTS (
    SELECT 1 FROM "goods_receipt_no_invoice_garage" n
     WHERE n."receipt_line_id" = rl."id" AND n."reverted_at" IS NULL)`;

const matchedSum = (column: 'link_id' | 'receipt_line_id', id: string) => `
  COALESCE((SELECT SUM(x."qty") FROM "goods_receipt_invoice_matches_garage" x
             WHERE x."${column}" = ${id} AND x."removed_at" IS NULL), 0)`;

export const invoiceLinesSql = (where: string): string => `
  SELECT l."id" AS "linkId", l."invoice_item_id" AS "invoiceItemId", inv."id" AS "invoiceId",
         inv."invoice_no" AS "invoiceNo", inv."invoice_date"::text AS "invoiceDate",
         inv."seller_name" AS "supplierName", l."item_code" AS "itemCode", ii."description" AS "itemName",
         ii."unit", l."qty"::float8 AS "qty", l."unit_cost"::float8 AS "unitPrice",
         GREATEST(l."qty"
           - CASE WHEN l."offset_posting_id" IS NULL THEN 0 ELSE COALESCE(l."offset_qty", 0) END
           - ${matchedSum('link_id', 'l."id"')}, 0)::float8 AS "openQty",
         NULLIF(TRIM(inv."seller_tax_code"), '') AS "taxCode",
         ARRAY(SELECT o."id"::text FROM "proc_orders_garage" o
                WHERE o."supplier_invoice_id" = inv."id" AND o."is_deleted" = false) AS "orderIds"
    FROM "invoice_item_links_garage" l
    JOIN "finance_invoices" inv ON inv."id" = l."invoice_id"
    LEFT JOIN "finance_invoice_items" ii ON ii."id" = l."invoice_item_id"
   WHERE ${LIVE_LINK_SQL} AND ${where}`;

export const receiptLinesSql = (where: string): string => `
  SELECT rl."id" AS "lineId", r."id" AS "receiptId", r."receipt_no" AS "receiptNo",
         to_char(r."receipt_date" AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS "receiptDate",
         COALESCE(NULLIF(r."supplier_name", ''), bp."name") AS "supplierName", r."branch_id" AS "branchId", r."branch_name" AS "branchName",
         rl."line_no" AS "lineNo", COALESCE(rl."item_code", rl."item_name") AS "itemCode",
         rl."item_name" AS "itemName", rl."unit", rl."qty_received"::float8 AS "qty",
         rl."unit_cost"::float8 AS "unitCost",
         GREATEST(rl."qty_received" - ${matchedSum('receipt_line_id', 'rl."id"')}, 0)::float8 AS "openQty",
         NULLIF(TRIM(bp."tax_code"), '') AS "taxCode",
         o."id" AS "orderId", o."order_no" AS "orderNo", o."supplier_invoice_id" AS "orderInvoiceId"
    FROM "goods_receipt_lines_garage" rl
    JOIN "goods_receipts_garage" r ON r."id" = rl."garage_goods_receipt_id"
    LEFT JOIN "business_partners_management" bp ON bp."id" = r."supplier_id" AND bp."is_deleted" = false
    LEFT JOIN "proc_orders_garage" o ON o."id" = r."garage_procurement_order_id" AND o."is_deleted" = false
   WHERE ${WAITING_LINE_SQL} AND ${where}`;

/** Mã hàng (chữ hoa) của các hóa đơn `$1` hoặc phiếu nhập `$1`, để chỉ xét các dòng cùng mã. */
export const ITEM_CODES_OF_INVOICES_SQL = `
  SELECT DISTINCT UPPER("item_code") AS "code" FROM "invoice_item_links_garage"
   WHERE "invoice_id" = ANY($1::uuid[]) AND "direction" = 'IN' AND "item_code" IS NOT NULL`;
export const ITEM_CODES_OF_RECEIPTS_SQL = `
  SELECT DISTINCT UPPER(COALESCE("item_code", "item_name")) AS "code" FROM "goods_receipt_lines_garage"
   WHERE "garage_goods_receipt_id" = ANY($1::uuid[])`;

/** Điều kiện lấy đủ dòng của mọi phiếu nhập, mọi hóa đơn có ít nhất một món thuộc các mã `$1`. */
export const RECEIPTS_WITH_CODES = `r."id" IN (
  SELECT z."garage_goods_receipt_id" FROM "goods_receipt_lines_garage" z
   WHERE UPPER(COALESCE(z."item_code", z."item_name")) = ANY($1::text[]))`;
export const INVOICES_WITH_CODES = `l."invoice_id" IN (
  SELECT z."invoice_id" FROM "invoice_item_links_garage" z
   WHERE z."direction" = 'IN' AND UPPER(z."item_code") = ANY($1::text[]))`;

/**
 * Bỏ các cặp không còn đúng: hóa đơn hết hiệu lực, dòng hóa đơn đổi mã, phiếu nhập đã hủy, hoặc dòng hóa đơn giảm
 * số lượng xuống dưới số đã khớp. `$1` danh sách hóa đơn, `$2` danh sách phiếu nhập; trả hóa đơn bị ảnh hưởng.
 */
export const DROP_STALE_MATCHES_SQL = `
  WITH scope AS (
    SELECT x."id", x."link_id", x."receipt_line_id", x."qty", x."created_at"
      FROM "goods_receipt_invoice_matches_garage" x
      JOIN "invoice_item_links_garage" l ON l."id" = x."link_id"
      JOIN "goods_receipt_lines_garage" rl ON rl."id" = x."receipt_line_id"
     WHERE x."removed_at" IS NULL
       AND (l."invoice_id" = ANY($1::uuid[]) OR rl."garage_goods_receipt_id" = ANY($2::uuid[]))
  ), stale AS (
    SELECT s."id" FROM scope s
     WHERE NOT EXISTS (
       SELECT 1 FROM "invoice_item_links_garage" l
         JOIN "finance_invoices" inv ON inv."id" = l."invoice_id"
         JOIN "goods_receipt_lines_garage" rl ON rl."id" = s."receipt_line_id"
         JOIN "goods_receipts_garage" r ON r."id" = rl."garage_goods_receipt_id"
        WHERE l."id" = s."link_id" AND ${LIVE_LINK_SQL}
          AND UPPER(l."item_code") = UPPER(COALESCE(rl."item_code", rl."item_name"))
          AND r."is_deleted" = false AND r."status" = 'POSTED'
          AND l."qty" - CASE WHEN l."offset_posting_id" IS NULL THEN 0 ELSE COALESCE(l."offset_qty", 0) END
              >= ${matchedSum('link_id', 'l."id"')} - 0.0005)
  ), gone AS (
    DELETE FROM "goods_receipt_invoice_matches_garage" d USING stale
     WHERE d."id" = stale."id" RETURNING d."link_id"
  )
  SELECT DISTINCT l."invoice_id" AS "id" FROM gone JOIN "invoice_item_links_garage" l ON l."id" = gone."link_id"`;

/** `$1` danh sách phiếu nhập: số đã khớp, số được bù và số đã chốt không hóa đơn của từng dòng. */
export const RECEIPT_LINE_STATES_SQL = `
  SELECT rl."garage_goods_receipt_id" AS "receiptId", rl."id" AS "lineId",
         rl."qty_received"::float8 AS "qty", rl."has_invoice" AS "hasInvoice",
         (${matchedSum('receipt_line_id', 'rl."id"')}
          + COALESCE((SELECT SUM(k."offset_qty") FROM "invoice_item_links_garage" k
                       WHERE k."offset_receipt_line_id" = rl."id" AND k."offset_posting_id" IS NOT NULL), 0)
         )::float8 AS "matchedQty",
         COALESCE((SELECT SUM(n."qty") FROM "goods_receipt_no_invoice_garage" n
                    WHERE n."receipt_line_id" = rl."id" AND n."reverted_at" IS NULL), 0)::float8 AS "noInvoiceQty"
    FROM "goods_receipt_lines_garage" rl
   WHERE rl."garage_goods_receipt_id" = ANY($1::uuid[])
   ORDER BY rl."line_no"`;

const MATCHED_INVOICES = `
  SELECT x."id", x."receipt_line_id" AS "receiptLineId", x."link_id" AS "linkId", x."qty"::float8 AS "qty",
         x."matched_by" AS "matchedBy", l."unit_cost"::float8 AS "unitPrice", inv."id" AS "invoiceId",
         inv."invoice_no" AS "invoiceNo", inv."invoice_date"::text AS "invoiceDate",
         inv."seller_name" AS "sellerName"
    FROM "goods_receipt_invoice_matches_garage" x
    JOIN "invoice_item_links_garage" l ON l."id" = x."link_id"
    JOIN "finance_invoices" inv ON inv."id" = l."invoice_id"
    JOIN "goods_receipt_lines_garage" rl ON rl."id" = x."receipt_line_id"`;

/** `$1` danh sách phiếu nhập: các hóa đơn đã khớp của từng dòng. */
export const MATCHES_OF_RECEIPTS_SQL = `${MATCHED_INVOICES}
   WHERE x."removed_at" IS NULL AND rl."garage_goods_receipt_id" = ANY($1::uuid[])
   ORDER BY inv."invoice_date", inv."invoice_no"`;

/** `$1` liên kết dòng hóa đơn hoặc dòng phiếu nhập: các cặp đang khớp. */
export const PAIRS_OF_LINE_SQL = `
  SELECT "link_id" AS "linkId", "receipt_line_id" AS "receiptLineId", "qty"::float8 AS "qty"
    FROM "goods_receipt_invoice_matches_garage"
   WHERE "removed_at" IS NULL AND ("link_id" = $1 OR "receipt_line_id" = $1)`;

/** `$1` dòng hóa đơn (`finance_invoice_items.id`): các dòng phiếu nhập đã khớp. */
export const MATCHES_OF_INVOICE_ITEM_SQL = `
  SELECT x."id", x."receipt_line_id" AS "receiptLineId", x."qty"::float8 AS "qty", x."matched_by" AS "matchedBy",
         r."id" AS "receiptId", r."receipt_no" AS "receiptNo",
         to_char(r."receipt_date" AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS "receiptDate",
         rl."unit_cost"::float8 AS "unitCost"
    FROM "goods_receipt_invoice_matches_garage" x
    JOIN "invoice_item_links_garage" l ON l."id" = x."link_id"
    JOIN "goods_receipt_lines_garage" rl ON rl."id" = x."receipt_line_id"
    JOIN "goods_receipts_garage" r ON r."id" = rl."garage_goods_receipt_id"
   WHERE x."removed_at" IS NULL AND l."invoice_item_id" = $1
   ORDER BY r."receipt_date", r."receipt_no"`;

/** `$1` mã hàng, `$2` mã số thuế: dòng đơn mua đã phát hành còn hàng chưa nhận. */
export const OPEN_ORDER_LINES_SQL = `
  SELECT o."id" AS "orderId", o."order_no" AS "orderNo", o."order_date"::text AS "orderDate",
         o."supplier_name" AS "supplierName", ol."item_code" AS "itemCode",
         (ol."qty_ordered" - COALESCE(ol."qty_fulfilled", 0))::float8 AS "remainingQty",
         ol."unit_price"::float8 AS "unitPrice"
    FROM "proc_order_lines_garage" ol
    JOIN "proc_orders_garage" o ON o."id" = ol."order_id" AND o."is_deleted" = false
    JOIN "business_partners_management" bp ON bp."id" = o."supplier_id" AND bp."is_deleted" = false
   WHERE o."status" = 'ISSUED' AND UPPER(ol."item_code") = UPPER($1) AND TRIM(bp."tax_code") = $2
     AND ol."qty_ordered" > COALESCE(ol."qty_fulfilled", 0)
   ORDER BY o."order_date" DESC LIMIT 20`;
