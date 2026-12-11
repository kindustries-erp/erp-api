import {
  type CaseVoucherCase,
  type CaseVoucherRow,
  resolveVoucherWarnings,
} from '@/v2/modules/cases-garage/rules/case-voucher-warning.rules';
import type { CashflowVoucherGarageRow } from '../dto/cashflow-voucher-garage.types';

/** Trạng thái, mã phiếu DV và tổng phải thu của phiếu DV theo id. Tham số `$1` = mảng id. */
export const VOUCHER_WARNING_CASES_SQL = `SELECT "c"."id", "c"."case_code" AS "caseCode", "c"."status", "c"."total_amount_with_tax" AS "totalWithTax" FROM "cases_garage" "c" WHERE "c"."id" = ANY($1::uuid[])`;

/**
 * Gắn cảnh báo nghi nhập sai và mã phiếu DV vào từng dòng phiếu, cùng quy tắc với cột Cảnh báo của phiếu DV
 * (`cases-garage/rules/case-voucher-warning.rules.ts`). Phiếu không gắn phiếu DV, hoặc phiếu DV không tìm thấy, không có cảnh báo.
 */
export function attachVoucherWarnings(
  rows: readonly CashflowVoucherGarageRow[],
  cases: ReadonlyMap<string, CaseVoucherCase & { caseCode?: string | null }>,
  vouchersByCase: ReadonlyMap<string, readonly CaseVoucherRow[]>,
): CashflowVoucherGarageRow[] {
  const byVoucher = new Map<string, string[]>();
  for (const [caseId, c] of cases) {
    const found = resolveVoucherWarnings(c, vouchersByCase.get(caseId) ?? []);
    for (const [id, codes] of found.byVoucher) byVoucher.set(id, codes);
  }
  return rows.map((r) => ({
    ...r,
    caseCode:
      (r.caseId ? cases.get(r.caseId)?.caseCode : null) ?? r.caseCode ?? null,
    warnings: byVoucher.get(r.id) ?? [],
  }));
}
