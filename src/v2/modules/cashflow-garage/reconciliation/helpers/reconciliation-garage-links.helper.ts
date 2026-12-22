import type { ManagementRowForGarage } from '../../services/garage-voucher-management-link.service';
import { RECONCILIATION_GARAGE_HINTS } from './reconciliation-garage-hints';
import {
  managementError,
  type ReconciliationGarageCaseState,
  type ReconciliationGarageChange,
} from './reconciliation-garage-changes.helper';
import type { ReconciliationGarageRowError } from './reconciliation-garage-rows.helper';

/** Cột của phiếu chứa mã dòng tiền (trong `ReconciliationGarageTexts`). */
export const MANAGEMENT_FIELD = 'managementCode';

/** Phiếu có sẵn được gắn dòng tiền: thông tin cần để kiểm (số tiền là của cả phiếu, không phải phần của PDV). */
export interface ReconciliationGarageVoucherLinkInfo {
  id: string;
  voucherType: 'RECEIPT' | 'PAYMENT';
  amount: number;
  status: string;
  isDeleted: boolean;
  managementId: string | null;
}

/** `caseId:voucherId` → id phiếu. */
export const voucherIdOfEntity = (entityId: string | null) =>
  entityId ? (entityId.split(':')[1] ?? null) : null;

/**
 * Ô Mã dòng tiền của phiếu có sẵn: lúc tải trống, hệ thống vẫn trống, file điền mã
 * → LINK_ADD(MANAGEMENT) chọn được. Mọi lệch khác (đổi, xóa mã, hệ thống đã gắn) vẫn là MISMATCH để xem.
 */
export function toManagementLinks(
  changes: ReconciliationGarageChange[],
): ReconciliationGarageChange[] {
  return changes.map((c) => {
    const isNewLink =
      c.kind === 'MISMATCH' &&
      c.field === MANAGEMENT_FIELD &&
      !c.before &&
      !c.current &&
      Boolean(c.after);
    if (!isNewLink) return c;
    return {
      ...c,
      kind: 'LINK_ADD',
      target: 'MANAGEMENT',
      conflict: false,
      voucherId: voucherIdOfEntity(c.entityId),
    };
  });
}

/** Mã dòng tiền mà các LINK_ADD(MANAGEMENT) cần tra. */
export const managementLinkCodes = (changes: ReconciliationGarageChange[]) =>
  changes
    .filter((c) => c.kind === 'LINK_ADD' && c.target === 'MANAGEMENT')
    .map((c) => c.after ?? '');

export interface ReconciliationGarageLinkCheckContext {
  managements: Map<string, ManagementRowForGarage>;
  vouchers: Map<string, ReconciliationGarageVoucherLinkInfo>;
  caseStates: Map<string, ReconciliationGarageCaseState>;
  /** Tiền đã dành cho từng mã dòng tiền bởi các phiếu mới trong file. */
  usedByCode: Map<string, number>;
}

/**
 * Kiểm LINK_ADD(MANAGEMENT): phiếu còn hiệu lực, chưa gắn, đúng loại, không vượt tiền dòng tiền.
 * Một phiếu chia nhiều PDV có nhiều dòng: giữ dòng đầu, dòng sau cùng mã thì bỏ, khác mã thì lỗi.
 */
export function checkReconciliationGarageManagementLinks(
  changes: ReconciliationGarageChange[],
  ctx: ReconciliationGarageLinkCheckContext,
): {
  changes: ReconciliationGarageChange[];
  errors: ReconciliationGarageRowError[];
} {
  const errors: ReconciliationGarageRowError[] = [];
  const kept: ReconciliationGarageChange[] = [];
  const chosen = new Map<string, string>();
  for (const change of changes) {
    if (change.kind !== 'LINK_ADD' || change.target !== 'MANAGEMENT') {
      kept.push(change);
      continue;
    }
    const rowNumber = change.rowNumber ?? 0;
    const code = change.after ?? '';
    const voucherId = change.voucherId ?? '';
    const earlier = chosen.get(voucherId);
    if (earlier !== undefined) {
      if (earlier !== code) {
        errors.push({
          rowNumber,
          message: `Phiếu ${change.voucherCode ?? ''} đã được gắn mã ${earlier} ở dòng khác của file`,
          hint: RECONCILIATION_GARAGE_HINTS.managementDuplicate,
          sheet: 'RECON',
        });
      }
      continue;
    }
    const message = linkError(change, code, ctx);
    if (message) {
      errors.push({
        rowNumber,
        message,
        hint: RECONCILIATION_GARAGE_HINTS.management,
        sheet: 'RECON',
      });
      continue;
    }
    const row = ctx.managements.get(code)!;
    const voucher = ctx.vouchers.get(voucherId)!;
    chosen.set(voucherId, code);
    ctx.usedByCode.set(code, (ctx.usedByCode.get(code) ?? 0) + voucher.amount);
    kept.push({ ...change, managementId: row.id });
  }
  return { changes: kept, errors };
}

function linkError(
  change: ReconciliationGarageChange,
  code: string,
  ctx: ReconciliationGarageLinkCheckContext,
): string | null {
  const voucher = ctx.vouchers.get(change.voucherId ?? '');
  if (!voucher || voucher.isDeleted || voucher.status === 'CANCELLED') {
    return `Phiếu ${change.voucherCode ?? ''} đã hủy, không gắn dòng tiền được`;
  }
  if (voucher.managementId) {
    return `Phiếu ${change.voucherCode ?? ''} đã gắn dòng tiền khác, hãy gỡ trên phiếu trước`;
  }
  return managementError(
    {
      voucherType: voucher.voucherType,
      amount: voucher.amount,
      managementCode: code,
    },
    ctx.managements.get(code),
    ctx.caseStates.get(change.groupId)?.branchId ?? null,
    ctx.usedByCode.get(code) ?? 0,
  );
}
