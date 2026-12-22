/**
 * SQL migrate hóa đơn V1 sang bảng V2 riêng, giữ nguyên id:
 * `erp_invoices` → `finance_invoices`, `erp_invoice_items` → `finance_invoice_items`,
 * `erp_invoice_adjustment_netoff` → `finance_invoice_adjustments`.
 * Bảng V2 được tạo bằng `LIKE` nên cùng cột; danh sách cột vẫn lấy từ catalog (phần giao của hai bảng)
 * để không phụ thuộc thứ tự cột. Dòng đã có ở V2 (cùng id) giữ nguyên (`ON CONFLICT DO NOTHING`).
 */

export interface MigrationTable {
  key: 'invoices' | 'items' | 'adjustments';
  source: string;
  target: string;
  /** Điều kiện để dòng nguồn có cha ở V2 (FK). */
  parentCondition: string | null;
}

export const MIGRATION_TABLES: readonly MigrationTable[] = [
  {
    key: 'invoices',
    source: 'erp_invoices',
    target: 'finance_invoices',
    parentCondition: null,
  },
  {
    key: 'items',
    source: 'erp_invoice_items',
    target: 'finance_invoice_items',
    parentCondition:
      'EXISTS (SELECT 1 FROM finance_invoices p WHERE p.id = s.invoice_id)',
  },
  {
    key: 'adjustments',
    source: 'erp_invoice_adjustment_netoff',
    target: 'finance_invoice_adjustments',
    parentCondition:
      'EXISTS (SELECT 1 FROM finance_invoices p WHERE p.id = s.original_invoice_id)' +
      ' AND EXISTS (SELECT 1 FROM finance_invoices p WHERE p.id = s.adjusting_invoice_id)',
  },
];

/** Cột có ở cả hai bảng, theo thứ tự của bảng đích. $1 nguồn, $2 đích. */
export const COMMON_COLUMNS_SQL = `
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

/** Số dòng nguồn, số đã có ở V2 cùng id, số sẽ chép (có cha ở V2 hoặc là bảng gốc). */
export function buildCountSql(table: MigrationTable): string {
  const parent = table.parentCondition ?? 'true';
  return `
SELECT count(*)::int AS source_rows,
       count(*) FILTER (WHERE t.id IS NOT NULL)::int AS already_in_v2,
       count(*) FILTER (WHERE t.id IS NULL AND ${parent})::int AS to_copy,
       count(*) FILTER (WHERE t.id IS NULL AND NOT (${parent}))::int AS missing_parent
  FROM ${table.source} s
  LEFT JOIN ${table.target} t ON t.id = s.id`;
}

/** Chép dòng chưa có ở V2, giữ id. Trả id đã chép để ghi log (phục vụ hoàn tác). */
export function buildCopySql(table: MigrationTable, columns: string[]): string {
  if (!columns.length)
    throw new Error(`Không có cột chung cho ${table.target}`);
  if (!columns.includes('id')) throw new Error(`${table.target} thiếu cột id`);
  const list = columns.map(quote).join(', ');
  const select = columns.map((c) => `s.${quote(c)}`).join(', ');
  // Hóa đơn điều chỉnh đã ghép ở V2 thì giữ lần ghép của V2 (unique `adjusting_invoice_id`).
  const conflict = table.key === 'adjustments' ? '' : '(id) ';
  const where = table.parentCondition ? `WHERE ${table.parentCondition}` : '';
  return `
INSERT INTO ${table.target} (${list})
SELECT ${select} FROM ${table.source} s
${where}
ON CONFLICT ${conflict}DO NOTHING
RETURNING id`;
}

/**
 * Hóa đơn V2 trùng khóa định danh (chiều, số, ký hiệu, MST đối tác, tổng tiền) với hóa đơn V1 khác id.
 * Những cặp này sẽ thành hai bản ghi ở V2 sau khi chép, cần xem trước khi apply.
 */
export const IDENTITY_CONFLICT_SQL = `
SELECT f.id AS v2_id, e.id AS v1_id, f.direction, f.serial_no, f.invoice_no, f.total_amount::text
  FROM finance_invoices f
  JOIN erp_invoices e
    ON e.id <> f.id
   AND e.direction = f.direction
   AND e.invoice_no = f.invoice_no
   AND coalesce(e.serial_no, '') = coalesce(f.serial_no, '')
   AND coalesce(CASE e.direction WHEN 'IN' THEN e.seller_tax_code ELSE e.buyer_tax_code END, '')
     = coalesce(CASE f.direction WHEN 'IN' THEN f.seller_tax_code ELSE f.buyer_tax_code END, '')
   AND e.total_amount = f.total_amount
 WHERE NOT EXISTS (SELECT 1 FROM finance_invoices x WHERE x.id = e.id)
 ORDER BY f.invoice_no
 LIMIT 50`;

/** FK liên kết dòng tiền ↔ hóa đơn được tạo `NOT VALID`; sau khi chép thì kiểm lại toàn bộ. */
export const LINKS_FK_NAME = 'FK_cashflow_invoice_links_invoice_id';

export const LINKS_FK_STATE_SQL = `
SELECT convalidated FROM pg_constraint
 WHERE conrelid = 'cashflow_invoice_links'::regclass AND conname = $1`;

export const LINKS_ORPHAN_SQL = `
SELECT count(*)::int AS orphan FROM cashflow_invoice_links l
 WHERE NOT EXISTS (SELECT 1 FROM finance_invoices i WHERE i.id = l.invoice_id)`;

export const VALIDATE_LINKS_FK_SQL = `ALTER TABLE cashflow_invoice_links VALIDATE CONSTRAINT "${LINKS_FK_NAME}"`;

/** Phân bổ cấn trừ V2 còn hiệu lực trỏ vào hóa đơn chưa có ở V2 (trước/sau khi chép). */
export const NETOFF_ORPHAN_SQL = `
SELECT count(*)::int AS orphan FROM finance_netoff_allocations a
 WHERE a.target_type = 'INVOICE' AND a.reversed_at IS NULL AND a.reversal_of_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM finance_invoices i WHERE i.id = a.target_id)`;
