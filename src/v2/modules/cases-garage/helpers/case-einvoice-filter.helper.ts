import type { TableColumnDef } from '@/common/utils/table-query';
import { EINVOICE_EXPORTED_STATUSES } from '@/v2/core/engines/sinvoice';
import {
  EinvoiceBuyerRole,
  GARAGE_CASE_EINVOICE_DOCUMENT,
} from '../entities/case-einvoice.enums';

const EXPORTED_IN = EINVOICE_EXPORTED_STATUSES.map((s) => `'${s}'`).join(', ');

const EXPORTED_FROM =
  `FROM "einvoice_drafts_finance" "e"` +
  ` WHERE "e"."document_type" = '${GARAGE_CASE_EINVOICE_DOCUMENT}' AND "e"."document_id" = "c"."id"` +
  ` AND "e"."is_deleted" = false AND "e"."status" IN (${EXPORTED_IN})`;

const exportedSql = (role?: EinvoiceBuyerRole): string =>
  `EXISTS (SELECT 1 ${EXPORTED_FROM}${role ? ` AND "e"."buyer_role" = '${role}'` : ''})`;

/** Sắp theo các bên đã xuất; phiếu chưa xuất là NULL nên luôn xếp cuối. */
export const EINVOICE_SORT_DEF: TableColumnDef = {
  sql: `(SELECT STRING_AGG(DISTINCT "e"."buyer_role"::text, ',') ${EXPORTED_FROM})`,
  type: 'text',
};

const CONDITIONS: Record<string, string> = {
  CUSTOMER: exportedSql(EinvoiceBuyerRole.CUSTOMER),
  INSURER: exportedSql(EinvoiceBuyerRole.INSURER),
  NONE: `NOT ${exportedSql()}`,
};

/**
 * Lọc phiếu theo hóa đơn Viettel đã xuất từ ERP (gồm nháp và đã phát hành): `CUSTOMER` cho khách, `INSURER`
 * cho bảo hiểm, `NONE` chưa xuất cho bên nào. Nhiều giá trị nối bằng OR; giá trị lạ bị bỏ qua.
 */
export function einvoiceExportedSql(values: string[]): string | null {
  const cond = [...new Set(values)]
    .filter((v) => Object.hasOwn(CONDITIONS, v))
    .map((v) => CONDITIONS[v]);
  return cond.length ? `(${cond.join(' OR ')})` : null;
}
