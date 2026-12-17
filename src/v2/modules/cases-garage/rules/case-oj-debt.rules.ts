import type { EntityManager } from 'typeorm';
import type { CaseGarage } from '../entities/case-garage.entity';

/**
 * Luật công nợ xe ngoài (OJ) của V2: OJ đã gắn hóa đơn đầu ra còn hiệu lực thì tính công nợ (phải thu và
 * phải trả); chưa gắn (kể cả khi phiếu có VAT) thì loại khỏi công nợ. Đọc `case_invoice_links_garage`
 * và `finance_invoices`.
 */
export const isOjClassification = (classification?: string | null): boolean =>
  classification === 'OJ' || classification === 'OJ_NGOAI';

/**
 * Hóa đơn đầu ra còn hiệu lực: chưa xóa, không bị thay thế (4) hay hủy (6).
 * Hóa đơn bị điều chỉnh (5) vẫn còn hiệu lực.
 */
const ACTIVE_OUT_INVOICE_FROM_SQL = `FROM case_invoice_links_garage l
  JOIN finance_invoices i ON i.id = l.invoice_id
  WHERE l.link_type = 'OUT'
    AND i.is_deleted = false
    AND COALESCE(i.tax_invoice_status, 1) NOT IN (4, 6)
    AND UPPER(COALESCE(i.status::text, '')) <> 'CANCELLED'`;

export const ACTIVE_OUT_INVOICE_EXISTS_SQL = `SELECT EXISTS (
  SELECT 1 ${ACTIVE_OUT_INVOICE_FROM_SQL}
    AND l.case_id::text = $1
) AS has`;

const INVOICED_CASE_IDS_SQL = `SELECT DISTINCT l.case_id::text AS id
  ${ACTIVE_OUT_INVOICE_FROM_SQL}
    AND l.case_id::text = ANY($1::text[])`;

type ClassifiedCase = { id: string; classification?: string | null };

/** Tra theo lô cho danh sách và bảng kê: id các phiếu OJ đã gắn hóa đơn đầu ra còn hiệu lực. */
export async function findOjInvoicedCaseIds(
  manager: Pick<EntityManager, 'query'>,
  cases: ClassifiedCase[],
): Promise<Set<string>> {
  const ids = cases
    .filter((c) => isOjClassification(c.classification))
    .map((c) => c.id);
  if (!ids.length) return new Set();
  const rows: Array<{ id: string }> = await manager.query(
    INVOICED_CASE_IDS_SQL,
    [ids],
  );
  return new Set(rows.map((r) => r.id));
}

/** Trường `ojHasInvoice` của API: `null` khi phiếu không phải OJ. */
export const ojHasInvoiceOf = (
  row: ClassifiedCase,
  invoicedIds?: ReadonlySet<string>,
): boolean | null =>
  isOjClassification(row.classification)
    ? (invoicedIds?.has(row.id) ?? false)
    : null;

/** Giá trị `exclude_from_debt` của một phiếu OJ. Phiếu chưa lưu thì chưa thể có hóa đơn. */
export async function resolveOjExcludeFromDebt(
  manager: Pick<EntityManager, 'query'>,
  caseId: string | null | undefined,
): Promise<boolean> {
  if (!caseId) return true;
  const rows: Array<{ has: boolean }> = await manager.query(
    ACTIVE_OUT_INVOICE_EXISTS_SQL,
    [caseId],
  );
  return rows?.[0]?.has !== true;
}

/**
 * Cờ công nợ mới của phiếu OJ sau khi liên kết hóa đơn đổi. Trả `null` khi phiếu không phải OJ hoặc cờ không đổi.
 * Chỉ tính, không ghi: người gọi ghi cờ cùng snapshot và dấu sửa đè của phiếu.
 */
export async function nextOjExcludeFromDebt(
  manager: Pick<EntityManager, 'query'>,
  current: Pick<CaseGarage, 'id' | 'classification' | 'excludeFromDebt'>,
): Promise<boolean | null> {
  if (!isOjClassification(current.classification)) return null;
  const next = await resolveOjExcludeFromDebt(manager, current.id);
  return next === current.excludeFromDebt ? null : next;
}
