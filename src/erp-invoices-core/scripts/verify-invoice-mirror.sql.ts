/**
 * SQL kiểm mirror hóa đơn V2 → V1 (plan `invoice-gdt-sync-v2`, Task 4.1.1). Chỉ đọc.
 * V2 (`finance_*`) là nguồn; V1 (`erp_*`) phải có cùng id và cùng giá trị ở các cột Cổng quản.
 */

/** Cột Cổng quản ở hóa đơn: phải bằng nhau giữa V1 và V2 sau mỗi lần mirror. */
export const GDT_OWNED_INVOICE_COLUMNS = [
  'invoice_no',
  'serial_no',
  'invoice_date',
  'direction',
  'seller_tax_code',
  'buyer_tax_code',
  'pre_vat_amount',
  'vat_amount',
  'discount_amount',
  'total_amount',
  'tax_invoice_status',
  'tax_process_status',
  'tax_invoice_type',
  'related_invoice_no',
  'related_serial_no',
  'xml_file_key',
  // PDF gốc do V2 tải rồi mirror (plan `invoice-original-pdf-v2`).
  'pdf_file_key',
  'pdf_source',
  'pdf_error',
  'provider_code',
  'lookup_code',
  'lookup_url',
  'is_deleted',
] as const;

export const GDT_OWNED_ITEM_COLUMNS = [
  'invoice_id',
  'description',
  'unit',
  'quantity',
  'unit_price',
  'pre_vat_amount',
  'vat_amount',
  'discount_amount',
  'total_amount',
] as const;

const quote = (column: string) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(column))
    throw new Error(`Tên cột không hợp lệ: ${column}`);
  return `"${column}"`;
};

const tuple = (alias: string, columns: readonly string[]) =>
  `(${columns.map((c) => `${alias}.${quote(c)}`).join(', ')})`;

export const COUNTS_SQL = `
SELECT
  (SELECT count(*) FROM finance_invoices)::int AS v2_invoices,
  (SELECT count(*) FROM erp_invoices)::int AS v1_invoices,
  (SELECT count(*) FROM finance_invoices f WHERE NOT EXISTS (SELECT 1 FROM erp_invoices v WHERE v.id = f.id))::int AS chi_co_o_v2,
  (SELECT count(*) FROM erp_invoices v WHERE v.is_deleted = false
      AND NOT EXISTS (SELECT 1 FROM finance_invoices f WHERE f.id = v.id))::int AS chi_co_o_v1,
  (SELECT count(*) FROM finance_invoice_items)::int AS v2_items,
  (SELECT count(*) FROM erp_invoice_items)::int AS v1_items`;

/** Hóa đơn có ở cả hai bên nhưng lệch cột Cổng quản (tối đa `$1` dòng mẫu). */
export function buildInvoiceDriftSql(
  columns: readonly string[] = GDT_OWNED_INVOICE_COLUMNS,
): string {
  return `SELECT f.id, f.invoice_no, f.serial_no, f.direction
  FROM finance_invoices f
  JOIN erp_invoices v ON v.id = f.id
 WHERE ${tuple('f', columns)} IS DISTINCT FROM ${tuple('v', columns)}
 ORDER BY f.invoice_date DESC
 LIMIT $1`;
}

export function buildInvoiceDriftCountSql(
  columns: readonly string[] = GDT_OWNED_INVOICE_COLUMNS,
): string {
  return `SELECT count(*)::int AS lech
  FROM finance_invoices f
  JOIN erp_invoices v ON v.id = f.id
 WHERE ${tuple('f', columns)} IS DISTINCT FROM ${tuple('v', columns)}`;
}

/** Dòng hàng của hóa đơn đã có ở V1: thiếu bên nào hoặc lệch cột Cổng quản. */
export function buildItemDriftCountSql(
  columns: readonly string[] = GDT_OWNED_ITEM_COLUMNS,
): string {
  return `SELECT
  (SELECT count(*) FROM finance_invoice_items f
     WHERE EXISTS (SELECT 1 FROM erp_invoices p WHERE p.id = f.invoice_id)
       AND NOT EXISTS (SELECT 1 FROM erp_invoice_items v WHERE v.id = f.id))::int AS dong_thieu_o_v1,
  (SELECT count(*) FROM erp_invoice_items v
     WHERE EXISTS (SELECT 1 FROM finance_invoices p WHERE p.id = v.invoice_id)
       AND NOT EXISTS (SELECT 1 FROM finance_invoice_items f WHERE f.id = v.id))::int AS dong_thua_o_v1,
  (SELECT count(*) FROM finance_invoice_items f JOIN erp_invoice_items v ON v.id = f.id
     WHERE ${tuple('f', columns)} IS DISTINCT FROM ${tuple('v', columns)})::int AS dong_lech`;
}

/** Checksum cột Cổng quản trên tập id chung (so nhanh hai lần chạy). */
export function buildChecksumSql(
  columns: readonly string[] = GDT_OWNED_INVOICE_COLUMNS,
): string {
  const row = (alias: string) =>
    `md5(string_agg(${tuple(alias, columns)}::text, '|' ORDER BY ${alias}.id))`;
  return `SELECT ${row('f')} AS v2, ${row('v')} AS v1
  FROM finance_invoices f JOIN erp_invoices v ON v.id = f.id`;
}
