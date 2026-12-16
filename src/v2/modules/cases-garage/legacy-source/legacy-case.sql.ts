/**
 * Một cửa cho SQL thô chạm bảng `kgara_*` (V1). Khi V2 có nguồn riêng thì chỉ đổi ở đây.
 * Alias `c` = cases_garage.
 */

/** Tổng cấn trừ một loại; NULL khi vụ việc không có dòng cấn trừ loại đó. */
export const legacySettledSumSql = (type: 'RECEIPT' | 'PAYMENT'): string =>
  `(SELECT SUM(COALESCE(st.amount, 0)) FROM kgara_case_settlements st WHERE st.case_id = "c"."id" AND st.settlement_type = '${type}')`;

/** Tổng cấn trừ RECEIPT của một bên trả: `BH` là bảo hiểm, còn lại (kể cả trống) là khách. */
export const legacyPayerReceiptSumSql = (insurer: boolean): string =>
  `(SELECT SUM(COALESCE(st.amount, 0)) FROM kgara_case_settlements st WHERE st.case_id = "c"."id" AND st.settlement_type = 'RECEIPT' AND COALESCE(st.payer_type, '') ${insurer ? '=' : '<>'} 'BH')`;

export const LEGACY_HAS_LINKED_INVOICE_SQL =
  'EXISTS (SELECT 1 FROM kgara_case_linked_invoice l WHERE l."caseDbId" = "c"."id")';

export const LEGACY_LINKED_INVOICE_JOIN_SQL =
  'FROM kgara_case_linked_invoice l JOIN erp_invoices i ON i.id = l."invoiceId" AND COALESCE(i.is_deleted, false) = false WHERE l."caseDbId" = "c"."id"';

export const legacyLinkedInvoiceFromSql = (
  caseIdsSubquerySql: string,
  extraWhere = '',
): string => `
  FROM kgara_case_linked_invoice l
  JOIN erp_invoices i ON i.id = l."invoiceId" AND COALESCE(i.is_deleted, false) = false
  WHERE l."caseDbId" IN (${caseIdsSubquerySql})${extraWhere}
`;

/** Một khoản thu nhập tay và một khoản cấn trừ ngân hàng cùng số tiền (xem `rules/case-settlement.rules`). */
export const LEGACY_DUPLICATE_RECEIPT_SQL = `EXISTS (SELECT 1 FROM kgara_case_settlements dm JOIN kgara_case_settlements db ON db.case_id = dm.case_id AND db.amount = dm.amount AND db.id <> dm.id AND db.settlement_type = 'RECEIPT' AND db.bank_transaction_id IS NOT NULL WHERE dm.case_id = "c"."id" AND dm.settlement_type = 'RECEIPT' AND dm.source_channel = 'OFF_SYSTEM_MANUAL')`;

/** Có phiếu chi bằng đúng số tiền cho trước (sai số làm tròn 1 đồng). */
export const legacyHasPaymentOfSql = (amountSql: string): string =>
  `EXISTS (SELECT 1 FROM kgara_case_settlements pe WHERE pe.case_id = "c"."id" AND pe.settlement_type = 'PAYMENT' AND ABS(pe.amount - ${amountSql}) <= 1)`;
