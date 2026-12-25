/**
 * SQL của việc bù phiếu nhập không hóa đơn bằng dòng hóa đơn thay thế. Số đã bù của một dòng phiếu nhập
 * là tổng `offset_qty` của các liên kết đã chuyển ngăn (`offset_posting_id` khác null), không tính dòng
 * hóa đơn đang xét (`$1`). Số không hóa đơn của dòng: cả dòng nếu khai "Không" từ lúc nhập, còn lại là
 * phần kế toán đã chốt không có hóa đơn.
 */
const RECEIPT_LINE_SELECT = `
  SELECT rl."id", r."id" AS "receiptId", r."receipt_no" AS "receiptNo",
         to_char(r."receipt_date" AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS "receiptDate",
         r."supplier_name" AS "supplierName", r."branch_id" AS "branchId",
         r."branch_name" AS "branchName", r."status",
         rl."item_code" AS "itemCode", rl."item_name" AS "itemName", rl."unit",
         rl."qty_received" AS "qtyReceived", rl."unit_cost" AS "unitCost",
         CASE WHEN rl."has_invoice" = false THEN rl."qty_received" ELSE COALESCE((
           SELECT SUM(n."qty") FROM "goods_receipt_no_invoice_garage" n
            WHERE n."receipt_line_id" = rl."id" AND n."reverted_at" IS NULL), 0) END AS "noInvoiceQty",
         COALESCE(u."used", 0) AS "usedQty"
    FROM "goods_receipt_lines_garage" rl
    JOIN "goods_receipts_garage" r
      ON r."id" = rl."garage_goods_receipt_id" AND r."is_deleted" = false
    LEFT JOIN LATERAL (
      SELECT SUM(x."offset_qty") AS "used" FROM "invoice_item_links_garage" x
       WHERE x."offset_receipt_line_id" = rl."id" AND x."offset_posting_id" IS NOT NULL
         AND x."invoice_item_id" <> $1
    ) u ON true`;

/** Số hàng của một ngăn hóa đơn đang nằm ở kho Hàng đang chuyển của chi nhánh. */
const inTransit = (item: string, branch: string, flag: 0 | 1 = 0) => `
      SELECT SUM(s."qty_on_hand") AS "qty"
        FROM "garage_stock_warehouse_balances" s
        JOIN "garage_warehouses" w ON w."id" = s."warehouse_id" AND w."purpose" = 'TRANSIT'
       WHERE s."ledger_scope" = 'GARAGE' AND s."invoice_flag" = ${flag}
         AND s."item_code" = ${item} AND w."branch_id" = ${branch}`;

/** `$1` dòng hóa đơn đang xét, `$2` dòng phiếu nhập. */
export const RECEIPT_LINE_SQL = `${RECEIPT_LINE_SELECT} WHERE rl."id" = $2`;

/**
 * `$1` dòng hóa đơn, `$2` mã hàng thực. Dòng phiếu nhập không hóa đơn đã ghi sổ, cùng mã, còn số chưa bù;
 * kèm tồn ngăn không hóa đơn của mã ở chi nhánh phiếu nhập. Phiếu của chính bên xuất hóa đơn xếp trước.
 */
export const OFFSET_CANDIDATES_SQL = `
  SELECT c.*, GREATEST(COALESCE(b."qty_on_hand", 0) - COALESCE(t."qty", 0), 0) AS "onHandNoInvoice",
         EXISTS (
           SELECT 1 FROM "finance_invoice_items" ii
             JOIN "finance_invoices" inv ON inv."id" = ii."invoice_id"
             JOIN "goods_receipts_garage" r2 ON r2."id" = c."receiptId"
             JOIN "business_partners_management" bp ON bp."id" = r2."supplier_id"
            WHERE ii."id" = $1 AND bp."is_deleted" = false
              AND bp."tax_code" = NULLIF(TRIM(inv."seller_tax_code"), '')
         ) AS "sameSupplier"
    FROM (${RECEIPT_LINE_SELECT}
           WHERE r."status" = 'POSTED'
             AND UPPER(rl."item_code") = UPPER($2)) c
    LEFT JOIN "garage_stock_balances" b
      ON b."ledger_scope" = 'GARAGE' AND b."invoice_flag" = 0
     AND b."item_code" = c."itemCode" AND b."branch_id" IS NOT DISTINCT FROM c."branchId"
    LEFT JOIN LATERAL (${inTransit('c."itemCode"', 'c."branchId"')}) t ON true
   WHERE c."noInvoiceQty" - c."usedQty" > 0
   ORDER BY "sameSupplier" DESC, c."receiptDate" DESC, c."receiptNo" DESC
   LIMIT 50`;

/**
 * Hàng trong một ngăn hóa đơn của một mã ở một chi nhánh, theo sổ kho thật: `$1` mã hàng, `$2` chi nhánh.
 * `onHand` tồn tại chỗ, không tính hàng đang trên đường. `movedAway` số đang trên đường hoặc đã sang chi
 * nhánh khác. `used` số đã xuất dùng hoặc điều chỉnh giảm.
 */
export const bucketOnHandSql = (flag: 0 | 1): string => `
  SELECT GREATEST(COALESCE(b."qty", 0) - COALESCE(t."qty", 0), 0) AS "onHand",
         COALESCE(t."qty", 0) + GREATEST(COALESCE(x."moved", 0), 0) AS "movedAway",
         GREATEST(COALESCE(x."used", 0), 0) AS "used"
    FROM (SELECT SUM("qty_on_hand") AS "qty" FROM "garage_stock_balances"
           WHERE "ledger_scope" = 'GARAGE' AND "invoice_flag" = ${flag}
             AND "item_code" = $1 AND "branch_id" IS NOT DISTINCT FROM $2::uuid) b
    CROSS JOIN (${inTransit('$1', '$2::uuid', flag)}) t
    CROSS JOIN (
      SELECT SUM("qty_out" - "qty_in") FILTER (WHERE "transaction_type" LIKE 'TRANSFER_BRANCH%') AS "moved",
             SUM("qty_out" - "qty_in") FILTER (
               WHERE "document_type" IN ('GARAGE_STOCK_ISSUE', 'GARAGE_STOCK_ADJUSTMENT')) AS "used"
        FROM "garage_stock_transactions"
       WHERE "ledger_scope" = 'GARAGE' AND "invoice_flag" = ${flag}
         AND "item_code" = $1 AND "branch_id" IS NOT DISTINCT FROM $2::uuid) x`;

/** `$1` danh sách phiếu nhập: các dòng hóa đơn đang bù cho từng dòng phiếu nhập. */
export const RECEIPT_OFFSETS_SQL = `
  SELECT l."offset_receipt_line_id" AS "receiptLineId", l."offset_qty" AS "qty",
         COALESCE(l."offset_issued_qty", 0) AS "issuedQty",
         inv."id" AS "invoiceId", inv."invoice_no" AS "invoiceNo",
         inv."invoice_date"::text AS "invoiceDate", inv."seller_name" AS "sellerName"
    FROM "invoice_item_links_garage" l
    JOIN "goods_receipt_lines_garage" rl ON rl."id" = l."offset_receipt_line_id"
    JOIN "finance_invoices" inv ON inv."id" = l."invoice_id"
   WHERE rl."garage_goods_receipt_id" = ANY($1::uuid[]) AND l."offset_posting_id" IS NOT NULL
   ORDER BY inv."invoice_date", inv."invoice_no"`;
