import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

/**
 * Mirror một chiều hóa đơn V2 (`finance_invoices`, `finance_invoice_items`) về bảng V1, giữ nguyên id.
 * Đây là chỗ duy nhất của V2 được ghi bảng hóa đơn V1 (khai ngoại lệ trong `v2-legacy-tables-boundary.spec.ts`).
 * V1 còn đọc hóa đơn cho sổ phụ tùng VinFast, garage và màn hình cũ, nên mỗi lần đồng bộ GDT ghi V2
 * xong thì gọi `mirror` trong cùng transaction.
 *
 * - Hóa đơn chưa có ở V1: chép đủ cột chung.
 * - Đã có: chỉ ghi đè cột Cổng quản; cột ERP tự quản (danh mục, ghi chú, chi nhánh đã gán,
 *   lệnh quyết toán/biển số đã sửa) giữ nguyên, chỉ điền khi V1 đang trống.
 * - Dòng hàng: upsert theo id; dòng V1 không còn ở V2 (Cổng đã bỏ) bị xóa.
 */

export const LEGACY_INVOICES = 'erp_invoices';
export const LEGACY_ITEMS = 'erp_invoice_items';
export const V2_INVOICES = 'finance_invoices';
export const V2_ITEMS = 'finance_invoice_items';

/** Cột Cổng quản ở hóa đơn: luôn lấy giá trị V2. */
export const MIRROR_OVERWRITE_INVOICE_COLUMNS = [
  'seller_name',
  'seller_address',
  'seller_tax_code',
  'buyer_name',
  'buyer_address',
  'buyer_personal_name',
  'buyer_cccd',
  'buyer_tax_code',
  'description',
  'pre_vat_amount',
  'vat_rate',
  'vat_amount',
  'discount_amount',
  'total_amount',
  'tax_invoice_status',
  'tax_process_status',
  'tax_invoice_type',
  'related_invoice_no',
  'related_serial_no',
  'xml_file_key',
  // PDF gốc do V2 tải (`EinvoiceOriginalPdfService`): trạng thái và lỗi luôn theo V2.
  'pdf_source',
  'pdf_error',
  'updated_at',
] as const;

/**
 * Cột V2 làm chủ nhưng V1 có thể còn giá trị cũ: lấy V2 khi V2 có giá trị, V2 trống thì giữ V1.
 * Dùng cho file PDF gốc và thông tin tra cứu NCC (tải lại hoặc tải lên tay đổi key).
 */
export const MIRROR_PREFER_V2_INVOICE_COLUMNS = [
  'pdf_file_key',
  'provider_code',
  'lookup_code',
  'lookup_url',
] as const;

/** Cột ERP có thể sửa tay: chỉ điền khi V1 đang trống. */
export const MIRROR_FILL_INVOICE_COLUMNS = [
  'settlement_order',
  'license_plate',
  'invoice_no_normalized',
  'branch_id',
] as const;

/** Cột Cổng quản ở dòng hàng (mã hàng, phân loại dòng do ERP quản). */
export const MIRROR_OVERWRITE_ITEM_COLUMNS = [
  'description',
  'unit',
  'quantity',
  'unit_price',
  'pre_vat_amount',
  'vat_rate',
  'vat_amount',
  'discount_amount',
  'total_amount',
  'updated_at',
] as const;

export const MIRROR_COMMON_COLUMNS_SQL = `
SELECT t.column_name
  FROM information_schema.columns t
  JOIN information_schema.columns s
    ON s.table_schema = t.table_schema AND s.table_name = $1 AND s.column_name = t.column_name
 WHERE t.table_schema = current_schema() AND t.table_name = $2
 ORDER BY t.ordinal_position`;

const quote = (column: string): string => {
  if (!/^[a-z_][a-z0-9_]*$/.test(column)) {
    throw new Error(`Tên cột không hợp lệ: ${column}`);
  }
  return `"${column}"`;
};

function requireId(columns: readonly string[]): void {
  if (!columns.includes('id'))
    throw new Error('Thiếu cột id trong danh sách cột chung');
}

export function buildInvoiceMirrorSql(columns: readonly string[]): string {
  requireId(columns);
  const list = columns.map(quote).join(', ');
  const has = (c: string) => columns.includes(c);
  const sets = [
    ...MIRROR_OVERWRITE_INVOICE_COLUMNS.filter(has).map(
      (c) => `${quote(c)} = EXCLUDED.${quote(c)}`,
    ),
    ...MIRROR_FILL_INVOICE_COLUMNS.filter(has).map(
      (c) => `${quote(c)} = COALESCE(v.${quote(c)}, EXCLUDED.${quote(c)})`,
    ),
    ...MIRROR_PREFER_V2_INVOICE_COLUMNS.filter(has).map(
      (c) => `${quote(c)} = COALESCE(EXCLUDED.${quote(c)}, v.${quote(c)})`,
    ),
  ];
  if (has('branch_ids')) {
    sets.push(
      `"branch_ids" = CASE WHEN COALESCE(cardinality(v."branch_ids"), 0) = 0 THEN EXCLUDED."branch_ids" ELSE v."branch_ids" END`,
    );
  }
  return `INSERT INTO ${LEGACY_INVOICES} AS v (${list})
SELECT ${list} FROM ${V2_INVOICES} WHERE id = ANY($1::uuid[])
ON CONFLICT (id) DO UPDATE SET ${sets.join(', ')}`;
}

export function buildItemMirrorSql(columns: readonly string[]): string {
  requireId(columns);
  const list = columns.map(quote).join(', ');
  const sets = MIRROR_OVERWRITE_ITEM_COLUMNS.filter((c) =>
    columns.includes(c),
  ).map((c) => `${quote(c)} = EXCLUDED.${quote(c)}`);
  return `INSERT INTO ${LEGACY_ITEMS} AS v (${list})
SELECT ${list} FROM ${V2_ITEMS} WHERE invoice_id = ANY($1::uuid[])
ON CONFLICT (id) DO UPDATE SET ${sets.join(', ')}`;
}

/** Dòng V1 của các hóa đơn này mà V2 không còn (Cổng đã bỏ dòng). */
export const PRUNE_ITEMS_SQL = `DELETE FROM ${LEGACY_ITEMS} v
 WHERE v.invoice_id = ANY($1::uuid[])
   AND NOT EXISTS (SELECT 1 FROM ${V2_ITEMS} f WHERE f.id = v.id)`;

/**
 * Hóa đơn V2 chưa có ở V1 theo id nhưng V1 đã có bản cùng khóa (số, ký hiệu, đối tác, năm, tiền):
 * dấu hiệu chưa chạy script migrate V1 → V2. Chặn để không sinh hóa đơn trùng ở V1.
 */
export const LEGACY_DUPLICATE_SQL = `SELECT f.id AS v2_id, v.id AS v1_id, f.invoice_no
  FROM ${V2_INVOICES} f
  JOIN ${LEGACY_INVOICES} v
    ON v.id <> f.id
   AND v.is_deleted = false
   AND v.direction = f.direction
   AND v.invoice_no = f.invoice_no
   AND v.serial_no IS NOT DISTINCT FROM f.serial_no
   AND date_part('year', v.invoice_date) = date_part('year', f.invoice_date)
   AND v.total_amount = f.total_amount
   AND (CASE WHEN f.direction = 'IN' THEN v.seller_tax_code IS NOT DISTINCT FROM f.seller_tax_code
             ELSE v.buyer_tax_code IS NOT DISTINCT FROM f.buyer_tax_code END)
 WHERE f.id = ANY($1::uuid[])
   AND NOT EXISTS (SELECT 1 FROM ${LEGACY_INVOICES} x WHERE x.id = f.id)
 LIMIT 1`;

export class LegacyMirrorDuplicateError extends Error {
  constructor(invoiceNo: string, v1Id: string) {
    super(
      `LEGACY_IDENTITY_MISMATCH: hóa đơn ${invoiceNo} đã có ở V1 với id khác (${v1Id}). Chạy script migrate V1 → V2 trước.`,
    );
    this.name = 'LegacyMirrorDuplicateError';
  }
}

@Injectable()
export class LegacyInvoiceMirror {
  private sql?: { invoices: string; items: string };

  private async loadSql(manager: EntityManager) {
    if (this.sql) return this.sql;
    const cols = async (source: string, target: string) =>
      (
        (await manager.query(MIRROR_COMMON_COLUMNS_SQL, [source, target])) as {
          column_name: string;
        }[]
      ).map((r) => r.column_name);
    this.sql = {
      invoices: buildInvoiceMirrorSql(await cols(V2_INVOICES, LEGACY_INVOICES)),
      items: buildItemMirrorSql(await cols(V2_ITEMS, LEGACY_ITEMS)),
    };
    return this.sql;
  }

  /** Chạy trong transaction của lần ghi V2 (truyền `manager` của transaction đó). */
  async mirror(manager: EntityManager, invoiceIds: string[]): Promise<void> {
    const ids = [...new Set(invoiceIds.filter(Boolean))];
    if (ids.length === 0) return;
    const sql = await this.loadSql(manager);

    const duplicate = (await manager.query(LEGACY_DUPLICATE_SQL, [ids])) as {
      v1_id: string;
      invoice_no: string;
    }[];
    if (duplicate.length > 0) {
      throw new LegacyMirrorDuplicateError(
        duplicate[0].invoice_no,
        duplicate[0].v1_id,
      );
    }

    await manager.query(sql.invoices, [ids]);
    await manager.query(PRUNE_ITEMS_SQL, [ids]);
    await manager.query(sql.items, [ids]);
  }
}
