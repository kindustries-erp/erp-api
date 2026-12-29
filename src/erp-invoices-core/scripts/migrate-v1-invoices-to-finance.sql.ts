/**
 * SQL migrate hóa đơn V1 sang bảng V2 riêng, giữ nguyên id:
 * `erp_invoices` → `finance_invoices`, `erp_invoice_items` → `finance_invoice_items`,
 * `erp_invoice_adjustment_netoff` → `finance_invoice_adjustments`.
 * Bảng V2 được tạo bằng `LIKE` nên cùng cột; danh sách cột vẫn lấy từ catalog (phần giao của hai bảng)
 * để không phụ thuộc thứ tự cột. Dòng đã có ở V2 (cùng id) giữ nguyên (`ON CONFLICT DO NOTHING`).
 * Cột V2 cần mà V1 không có hoặc để trống (`line_no`, `invoice_no_normalized`, chẩn đoán PDF) được điền
 * ngay sau khi chép, chỉ trên các id vừa chép (`FILL_STEPS`).
 */
import {
  MANUAL_PDF_ERROR_PATTERNS,
  NOT_FOUND_PDF_ERROR_PATTERNS,
} from '../../migrations/20261218170000-add-finance-invoice-pdf-diagnostics';
import { normalizedInvoiceNoSql } from '../../v2/core/data/invoices/helpers/invoice-effective-amount.sql';

export interface MigrationTable {
  key: 'invoices' | 'items' | 'adjustments';
  source: string;
  target: string;
  /** Điều kiện để dòng nguồn có cha ở V2 (FK). */
  parentCondition: string | null;
  /** Điều kiện lọc theo ngày hóa đơn; null là lọc qua `parentCondition` (cả hai hóa đơn đã ở V2). */
  rangeCondition: ((range: InvoiceDateRange) => string) | null;
}

/** Khoảng ngày hóa đơn cần chép (`YYYY-MM-DD`, tính cả hai đầu); bỏ trống là không giới hạn. */
export interface InvoiceDateRange {
  from?: string;
  to?: string;
}

const isRealDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
};

/** Đọc `--from=` và `--to=`; sai định dạng hoặc ngược khoảng thì báo lỗi, không âm thầm chép tất cả. */
export function parseDateRange(argv: readonly string[]): InvoiceDateRange {
  const range: InvoiceDateRange = {};
  for (const arg of argv) {
    const match = /^--(from|to)(?:=(.*))?$/.exec(arg);
    if (!match) continue;
    const value = match[2] ?? '';
    if (!isRealDate(value))
      throw new Error(`--${match[1]} phải có dạng YYYY-MM-DD: "${value}"`);
    range[match[1] as 'from' | 'to'] = value;
  }
  if (range.from && range.to && range.from > range.to)
    throw new Error(`--from (${range.from}) sau --to (${range.to})`);
  return range;
}

/** Ngày đã qua `isRealDate` nên ghép thẳng vào SQL được. */
function dateCondition(column: string, { from, to }: InvoiceDateRange): string {
  for (const value of [from, to]) {
    if (value !== undefined && !isRealDate(value))
      throw new Error(`Ngày không hợp lệ: "${value}"`);
  }
  return [
    from && `${column} >= DATE '${from}'`,
    to && `${column} <= DATE '${to}'`,
  ]
    .filter(Boolean)
    .join(' AND ');
}

const hasRange = (range: InvoiceDateRange) =>
  range.from !== undefined || range.to !== undefined;

export const MIGRATION_TABLES: readonly MigrationTable[] = [
  {
    key: 'invoices',
    source: 'erp_invoices',
    target: 'finance_invoices',
    parentCondition: null,
    rangeCondition: (range) => dateCondition('s.invoice_date', range),
  },
  {
    key: 'items',
    source: 'erp_invoice_items',
    target: 'finance_invoice_items',
    parentCondition:
      'EXISTS (SELECT 1 FROM finance_invoices p WHERE p.id = s.invoice_id)',
    rangeCondition: (range) =>
      `EXISTS (SELECT 1 FROM erp_invoices r WHERE r.id = s.invoice_id AND ${dateCondition('r.invoice_date', range)})`,
  },
  {
    key: 'adjustments',
    source: 'erp_invoice_adjustment_netoff',
    target: 'finance_invoice_adjustments',
    parentCondition:
      'EXISTS (SELECT 1 FROM finance_invoices p WHERE p.id = s.original_invoice_id)' +
      ' AND EXISTS (SELECT 1 FROM finance_invoices p WHERE p.id = s.adjusting_invoice_id)',
    rangeCondition: null,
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
export function buildCountSql(
  table: MigrationTable,
  range: InvoiceDateRange = {},
): string {
  const parent = table.parentCondition ?? 'true';
  const where =
    hasRange(range) && table.rangeCondition
      ? `\n WHERE ${table.rangeCondition(range)}`
      : '';
  return `
SELECT count(*)::int AS source_rows,
       count(*) FILTER (WHERE t.id IS NOT NULL)::int AS already_in_v2,
       count(*) FILTER (WHERE t.id IS NULL AND ${parent})::int AS to_copy,
       count(*) FILTER (WHERE t.id IS NULL AND NOT (${parent}))::int AS missing_parent
  FROM ${table.source} s
  LEFT JOIN ${table.target} t ON t.id = s.id${where}`;
}

/** Chép dòng chưa có ở V2, giữ id. Trả id đã chép để ghi log (phục vụ hoàn tác). */
export function buildCopySql(
  table: MigrationTable,
  columns: string[],
  range: InvoiceDateRange = {},
): string {
  if (!columns.length)
    throw new Error(`Không có cột chung cho ${table.target}`);
  if (!columns.includes('id')) throw new Error(`${table.target} thiếu cột id`);
  const list = columns.map(quote).join(', ');
  const select = columns.map((c) => `s.${quote(c)}`).join(', ');
  // Hóa đơn điều chỉnh đã ghép ở V2 thì giữ lần ghép của V2 (unique `adjusting_invoice_id`).
  const conflict = table.key === 'adjustments' ? '' : '(id) ';
  const conditions = [
    table.parentCondition,
    hasRange(range) && table.rangeCondition
      ? table.rangeCondition(range)
      : null,
  ].filter(Boolean);
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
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

const anyLike = (patterns: readonly string[]) =>
  patterns.map((p) => `"pdf_error" ILIKE '${p}'`).join(' OR ');

export interface FillStep {
  /** Bảng có danh sách id vừa chép truyền vào `$1`. */
  key: MigrationTable['key'];
  label: string;
  sql: string;
}

/** Điền cột V2 cho các dòng vừa chép (`$1` uuid[]). Không đụng dòng V2 có từ trước. */
export const FILL_STEPS: readonly FillStep[] = [
  {
    key: 'invoices',
    label: 'invoice_no_normalized',
    sql: `
UPDATE finance_invoices
   SET invoice_no_normalized = ${normalizedInvoiceNoSql('invoice_no')}
 WHERE id = ANY($1::uuid[]) AND invoice_no_normalized IS NULL AND invoice_no <> ''`,
  },
  {
    // Cùng quy tắc phân loại với migration thêm cột; hóa đơn đã có file PDF thì không cần thử lại.
    key: 'invoices',
    label: 'pdf_fail_kind',
    sql: `
UPDATE finance_invoices
   SET pdf_fail_kind = CASE
         WHEN ${anyLike(NOT_FOUND_PDF_ERROR_PATTERNS)} THEN 'not_found'
         WHEN ${anyLike(MANUAL_PDF_ERROR_PATTERNS)} THEN 'manual'
         ELSE 'retryable' END,
       pdf_attempts = GREATEST(pdf_attempts, 1),
       pdf_attempted_at = COALESCE(pdf_attempted_at, updated_at)
 WHERE id = ANY($1::uuid[]) AND pdf_source = 'failed'
   AND pdf_file_key IS NULL AND pdf_fail_kind IS NULL`,
  },
  {
    // Thứ tự lưu ở V1 (V1 không có số dòng); đồng bộ lại chi tiết sẽ ghi theo thứ tự của Cổng.
    key: 'items',
    label: 'line_no',
    sql: `
UPDATE finance_invoice_items t
   SET line_no = s.rn
  FROM (SELECT i.id, row_number() OVER (PARTITION BY i.invoice_id ORDER BY i.created_at, i.ctid) AS rn
          FROM erp_invoice_items i
         WHERE i.invoice_id IN (SELECT c.invoice_id FROM erp_invoice_items c WHERE c.id = ANY($1::uuid[]))) s
 WHERE s.id = t.id AND t.id = ANY($1::uuid[]) AND t.line_no IS NULL`,
  },
];

/** Cùng khóa với `EinvoiceSyncLock`: không chép khi cron hoặc lệnh tay đang đồng bộ, và ngược lại. */
export const SYNC_LOCK_SQL = `
SELECT pg_try_advisory_xact_lock(hashtext('einvoice-gdt-sync:IN'))
   AND pg_try_advisory_xact_lock(hashtext('einvoice-gdt-sync:OUT')) AS ok`;
