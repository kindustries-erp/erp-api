/**
 * Phiếu thu của phiếu dịch vụ đã xuất hóa đơn phải gắn với sao kê. Chưa có tiền về thì ghi dự thu
 * (EXPECTED), có sao kê rồi mới chuyển Đã thu. Dùng chung cho API v1 và v2. Phiếu dịch vụ không xuất
 * hóa đơn chỉ ghi thu chi, không cần sao kê. Phiếu hệ thống tự sinh ghi thẳng repository nên không đi qua đây.
 */
import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import type { GarageVoucherRuleState } from './garage-cashflow-voucher-rules';

/** Trạng thái đã ghi nhận tiền thu. */
const RECEIVED_STATUSES: readonly string[] = ['PAID', 'APPROVED'];

export const RECEIPT_NEEDS_STATEMENT_MESSAGE =
  'Phiếu dịch vụ đã xuất hóa đơn: khoản đã thu phải gắn với sao kê ngân hàng. Hãy ghi dự thu, khi có sao kê thì gắn sao kê.';

/** Phiếu thu đã thu của một vụ việc, và thay đổi này có làm đổi tiền, vụ việc hay trạng thái không. */
export function receiptNeedsCheck(
  next: GarageVoucherRuleState,
  previous?: GarageVoucherRuleState,
): boolean {
  if (next.voucherType !== 'RECEIPT' || !next.caseId) return false;
  if (!RECEIVED_STATUSES.includes(next.paymentStatus ?? 'PAID')) return false;
  if (!previous) return true;
  const unchanged =
    previous.caseId === next.caseId &&
    String(previous.amount ?? '') === String(next.amount ?? '') &&
    (previous.paymentStatus ?? 'PAID') === (next.paymentStatus ?? 'PAID');
  return !unchanged;
}

/** Vụ việc (cùng id với `kgara_cases`) có hóa đơn đầu ra chưa xóa, qua số chứng từ hoặc liên kết. */
export async function caseHasInvoice(
  manager: EntityManager,
  caseId: string,
): Promise<boolean> {
  const rows: unknown[] = await manager.query(
    `SELECT 1 FROM kgara_cases k
      WHERE k.id = $1
        AND (EXISTS (SELECT 1 FROM erp_invoices i
                      WHERE i.is_deleted = false AND i.settlement_order = k.so_chung_tu)
          OR EXISTS (SELECT 1 FROM kgara_case_linked_invoice l
                       JOIN erp_invoices i ON i.id = l."invoiceId" AND i.is_deleted = false
                      WHERE l."caseDbId" = k.id))
      LIMIT 1`,
    [caseId],
  );
  return rows.length > 0;
}

/** Phiếu đang lưu đã gắn sao kê (trực tiếp hoặc qua cấn trừ ngân hàng). */
async function voucherHasStatement(
  manager: EntityManager,
  voucherId: string,
): Promise<boolean> {
  const rows: unknown[] = await manager.query(
    `SELECT 1 WHERE EXISTS (SELECT 1 FROM cashflow_vouchers_garage v WHERE v.id = $1 AND v.erp_bank_transaction_id IS NOT NULL)
         OR EXISTS (SELECT 1 FROM kgara_case_settlements s WHERE s.cashflow_voucher_id = $1 AND s.bank_transaction_id IS NOT NULL)
         OR EXISTS (SELECT 1 FROM kgara_cashflow_vouchers k WHERE k.id = $1 AND k.erp_bank_transaction_id IS NOT NULL)`,
    [voucherId],
  );
  return rows.length > 0;
}

export async function assertGarageReceiptEvidence(
  manager: EntityManager,
  next: GarageVoucherRuleState,
  previous?: GarageVoucherRuleState,
  voucherId?: string,
): Promise<void> {
  if (!receiptNeedsCheck(next, previous)) return;
  if (!(await caseHasInvoice(manager, next.caseId as string))) return;
  if (voucherId && (await voucherHasStatement(manager, voucherId))) return;
  throw new BadRequestException(RECEIPT_NEEDS_STATEMENT_MESSAGE);
}
