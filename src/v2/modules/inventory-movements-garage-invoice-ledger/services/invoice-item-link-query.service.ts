import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { buildPagination } from '@/common/utils/paginated-result';
import type {
  InvoiceItemLinkResponseDto,
  QueryInvoiceItemLinkDto,
} from '../dto/invoice-stock.dto';

const FROM = `
  FROM "finance_invoice_items" ii
  JOIN "finance_invoices" inv ON inv."id" = ii."invoice_id" AND inv."is_deleted" = false
  LEFT JOIN "invoice_item_links_garage" l ON l."invoice_item_id" = ii."id"`;
const STATUS = `COALESCE(l."status", 'PENDING')`;

interface LinkRow extends Omit<
  InvoiceItemLinkResponseDto,
  'qty' | 'unitPrice' | 'offsetQty' | 'offsetIssuedQty'
> {
  offsetQty: string | null;
  offsetIssuedQty: string | null;
  qty: string | null;
  unitPrice: string | null;
}

/**
 * Danh sách dòng hóa đơn theo trạng thái ghép. Dòng chưa có bản ghi liên kết là `PENDING`, nên không cần
 * tạo sẵn liên kết cho mọi dòng hóa đơn. Chỉ lấy dòng có số lượng dương (dòng ghi kho được).
 */
@Injectable()
export class InvoiceItemLinkQueryService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async list(query: QueryInvoiceItemLinkDto) {
    const page = Math.max(1, query.page ?? 1);
    const pageSize = Math.min(200, Math.max(1, query.pageSize ?? 20));
    const { where, params } = this.filters(query);

    const statusParams = [...params];
    let statusWhere = where;
    if (query.status) {
      statusParams.push(query.status.split(','));
      statusWhere += ` AND ${STATUS} = ANY($${statusParams.length}::text[])`;
    }
    const [{ total }] = (await this.dataSource.query(
      `SELECT COUNT(*)::int AS "total" ${FROM} WHERE ${statusWhere}`,
      statusParams,
    )) as [{ total: number }];
    const rows = (await this.dataSource.query(
      `SELECT ii."id", inv."id" AS "invoiceId", inv."invoice_no" AS "invoiceNo",
              inv."serial_no" AS "serialNo", inv."invoice_date"::text AS "invoiceDate",
              inv."direction",
              CASE WHEN inv."direction" = 'IN' THEN inv."seller_name" ELSE inv."buyer_name" END AS "partnerName",
              ii."line_no" AS "lineNo", ii."description", ii."item_code" AS "sourceItemCode",
              ii."unit", ii."quantity" AS "qty",
              COALESCE(ii."unit_price", 0) AS "unitPrice",
              ${STATUS} AS "status", l."item_code" AS "itemCode", g."item_name" AS "itemName",
              l."matched_by" AS "matchedBy", l."note",
              COALESCE(l."is_substitute", false) AS "isSubstitute",
              l."offset_receipt_line_id" AS "offsetReceiptLineId",
              CASE WHEN l."offset_posting_id" IS NULL THEN NULL ELSE l."offset_qty" END AS "offsetQty",
              CASE WHEN l."offset_posting_id" IS NULL THEN NULL ELSE l."offset_issued_qty" END AS "offsetIssuedQty",
              l."invoice_item_code" AS "invoiceItemCode", b."item_name" AS "invoiceItemName",
              (inv."direction" = 'IN' AND COALESCE(g."is_invoice_only", false)
                AND NOT COALESCE(l."is_substitute", false)) AS "needsOffset",
              (SELECT r."receipt_no" FROM "goods_receipt_lines_garage" rl
                 JOIN "goods_receipts_garage" r ON r."id" = rl."garage_goods_receipt_id"
                WHERE rl."id" = l."offset_receipt_line_id") AS "offsetReceiptNo"
         ${FROM}
         LEFT JOIN "items_garage" g ON g."item_code" = l."item_code" AND g."is_deleted" = false
         LEFT JOIN "items_garage" b ON b."item_code" = l."invoice_item_code" AND b."is_deleted" = false
        WHERE ${statusWhere}
        ORDER BY inv."invoice_date" DESC, inv."invoice_no" DESC, ii."line_no" NULLS LAST, ii."id"
        LIMIT $${statusParams.length + 1} OFFSET $${statusParams.length + 2}`,
      [...statusParams, pageSize, (page - 1) * pageSize],
    )) as LinkRow[];
    const counts = (await this.dataSource.query(
      `SELECT ${STATUS} AS "status", COUNT(*)::int AS "n" ${FROM} WHERE ${where} GROUP BY 1`,
      params,
    )) as { status: string; n: number }[];

    return {
      items: rows.map((row) => ({
        ...row,
        qty: Number(row.qty ?? 0),
        unitPrice: Number(row.unitPrice ?? 0),
        offsetQty: row.offsetQty == null ? null : Number(row.offsetQty),
        offsetIssuedQty:
          row.offsetIssuedQty == null ? null : Number(row.offsetIssuedQty),
        needsOffset: Boolean(row.needsOffset),
      })),
      pagination: buildPagination(page, pageSize, total),
      extraData: {
        statusCounts: Object.fromEntries(counts.map((c) => [c.status, c.n])),
      },
    };
  }

  /** Điều kiện chung (không gồm `status`), tham số hóa toàn bộ giá trị từ người dùng. */
  private filters(query: QueryInvoiceItemLinkDto) {
    const params: unknown[] = [];
    const parts = [`COALESCE(ii."quantity", 0) > 0`];
    const add = (sql: string, value: unknown) => {
      params.push(value);
      parts.push(sql.replace('?', `$${params.length}`));
    };
    if ((query.scope ?? 'garage') === 'garage') {
      parts.push(
        `EXISTS (SELECT 1 FROM "invoice_item_links_garage" x
                  WHERE x."invoice_id" = inv."id" AND x."item_code" IS NOT NULL)`,
      );
    }
    if (query.direction) add(`inv."direction" = ?`, query.direction);
    if (query.substitute)
      add(`COALESCE(l."is_substitute", false) = ?`, query.substitute === '1');
    if (query.dateFrom) add(`inv."invoice_date" >= ?`, query.dateFrom);
    if (query.dateTo) add(`inv."invoice_date" <= ?`, query.dateTo);
    const search = query.search?.trim();
    if (search) {
      params.push(`%${search.replace(/[\\%_]/g, '\\$&')}%`);
      const p = `$${params.length}`;
      parts.push(
        `(inv."invoice_no" ILIKE ${p} OR ii."description" ILIKE ${p}
          OR ii."item_code" ILIKE ${p} OR l."item_code" ILIKE ${p}
          OR l."invoice_item_code" ILIKE ${p})`,
      );
    }
    return { where: parts.join(' AND '), params };
  }
}
