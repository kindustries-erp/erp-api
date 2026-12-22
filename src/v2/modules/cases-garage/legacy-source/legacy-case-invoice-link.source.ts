import type { EntityManager } from 'typeorm';

import { nextOjExcludeFromDebt } from '../rules/case-oj-debt.rules';

/**
 * Chuyển một lần liên kết hóa đơn của phiếu dịch vụ từ V1 (`kgara_case_linked_invoice`) sang V2
 * (`case_invoice_links_garage`), KINDU-5314. Giữ id, ghi chú, ngày tạo để chạy lại không trùng và hoàn tác được.
 */

/** Lý do một liên kết V1 không chuyển được; NULL là chuyển được. */
const REASON_SQL = `CASE
    WHEN c.id IS NULL THEN 'PHIEU_KHONG_CO_O_V2'
    WHEN i.id IS NULL THEN 'HOA_DON_KHONG_CO_O_V2'
    WHEN UPPER(COALESCE(i.direction, '')) IS DISTINCT FROM UPPER(l."linkType"::text) THEN 'LECH_CHIEU_HOA_DON'
  END`;

const SOURCE_SQL = `SELECT l.id, c.id AS case_id, i.id AS invoice_id, UPPER(l."linkType"::text) AS link_type,
    l.note, l."createdAt" AS created_at, l."updatedAt" AS updated_at, ${REASON_SQL} AS reason
  FROM kgara_case_linked_invoice l
  LEFT JOIN cases_garage c ON c.id::text = l."caseDbId"::text AND c.is_deleted = false
  LEFT JOIN finance_invoices i ON i.id::text = l."invoiceId"::text AND i.is_deleted = false`;

export const SKIPPED_LINKS_SQL = `SELECT s.id::text AS id, s.reason FROM (${SOURCE_SQL}) s
  WHERE s.reason IS NOT NULL ORDER BY s.reason, s.id`;

/** Cặp phiếu và hóa đơn đã có ở V2 (kể cả người dùng tự gắn) thì giữ nguyên dòng V2. */
export const COPY_LINKS_SQL = `INSERT INTO case_invoice_links_garage
    (id, case_id, invoice_id, link_type, note, created_at, updated_at)
  SELECT s.id, s.case_id, s.invoice_id, s.link_type, s.note, s.created_at, s.updated_at
  FROM (${SOURCE_SQL}) s WHERE s.reason IS NULL
  ON CONFLICT DO NOTHING
  RETURNING id::text AS id, case_id::text AS "caseId"`;

const COUNTS_SQL = `SELECT (SELECT count(*)::int FROM kgara_case_linked_invoice) AS v1,
  (SELECT count(*)::int FROM case_invoice_links_garage) AS v2`;

const CASES_SQL = `SELECT id::text AS id, case_code AS "caseCode", classification,
    exclude_from_debt AS "excludeFromDebt"
  FROM cases_garage WHERE id = ANY($1::uuid[]) ORDER BY case_code`;

export interface CaseInvoiceLinkCopyResult {
  v1: number;
  before: number;
  after: number;
  skipped: Array<{ id: string; reason: string }>;
  copied: Array<{ id: string; caseId: string }>;
}

interface LinkedCase {
  id: string;
  caseCode: string;
  classification: string | null;
  excludeFromDebt: boolean;
}

/**
 * Chép trong transaction của người gọi. Ném lỗi nếu cờ công nợ của phiếu OJ nào phải đổi theo liên kết mới:
 * script không dựng lại sổ nợ, nên trường hợp đó phải xử lý qua API gắn hóa đơn.
 */
export async function copyCaseInvoiceLinks(
  m: Pick<EntityManager, 'query'>,
): Promise<CaseInvoiceLinkCopyResult> {
  const counts = async (): Promise<{ v1: number; v2: number }> =>
    ((await m.query(COUNTS_SQL)) as Array<{ v1: number; v2: number }>)[0];
  const before = await counts();
  const skipped = (await m.query(
    SKIPPED_LINKS_SQL,
  )) as CaseInvoiceLinkCopyResult['skipped'];
  const copied = (await m.query(
    COPY_LINKS_SQL,
  )) as CaseInvoiceLinkCopyResult['copied'];

  const caseIds = [...new Set(copied.map((row) => row.caseId))];
  const cases = (await m.query(CASES_SQL, [caseIds])) as LinkedCase[];
  const flagChanges: string[] = [];
  for (const row of cases) {
    if ((await nextOjExcludeFromDebt(m, row as never)) !== null) {
      flagChanges.push(row.caseCode);
    }
  }
  if (flagChanges.length > 0) {
    throw new Error(
      `Cờ công nợ OJ sẽ đổi ở ${flagChanges.join(', ')}: dừng, không ghi.`,
    );
  }
  return {
    v1: before.v1,
    before: before.v2,
    after: (await counts()).v2,
    skipped,
    copied,
  };
}
