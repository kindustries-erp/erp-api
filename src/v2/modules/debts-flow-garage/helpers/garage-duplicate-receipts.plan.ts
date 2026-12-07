/**
 * Kế hoạch hủy phiếu thu/chi ghi trùng của garage (KINDU-3514): chỉ hủy phiếu nằm trong danh sách đã duyệt,
 * và chỉ khi phiếu giữ lại (có sao kê) còn hiệu lực. Hàm thuần, không đụng DB.
 */

export interface DuplicateTarget {
  voucherCode: string;
  caseCode: string;
  voucherType: 'RECEIPT' | 'PAYMENT';
  amount: number;
  /** Phiếu giữ lại: phải còn hiệu lực và đã gắn giao dịch sao kê. */
  keepVoucherCode: string;
  /** Phiếu giữ có thể thuộc phiếu dịch vụ khác (phiếu gắn nhầm vụ việc). */
  keepInOtherCase?: boolean;
}

export interface VoucherRow {
  id: string;
  voucherCode: string;
  voucherType: string;
  status: string;
  amount: number;
  isDeleted: boolean;
  caseCode: string | null;
  erpBankTransactionId: string | null;
}

export type CancelAction = 'CANCEL' | 'SKIP_ALREADY' | 'ERROR';

export interface CancelPlanItem {
  target: DuplicateTarget;
  voucher: VoucherRow | null;
  action: CancelAction;
  reason?: string;
}

const ALIVE_STATUSES = ['PAID'];

function check(
  target: DuplicateTarget,
  rows: Map<string, VoucherRow>,
): CancelPlanItem {
  const voucher = rows.get(target.voucherCode) ?? null;
  const error = (reason: string): CancelPlanItem => ({
    target,
    voucher,
    action: 'ERROR',
    reason,
  });
  if (!voucher) return error('Không thấy phiếu');
  if (voucher.isDeleted) return error('Phiếu đã bị xóa');
  if (voucher.voucherType !== target.voucherType) {
    return error(
      `Loại phiếu ${voucher.voucherType}, mong đợi ${target.voucherType}`,
    );
  }
  if (voucher.caseCode !== target.caseCode) {
    return error(
      `Phiếu dịch vụ ${voucher.caseCode}, mong đợi ${target.caseCode}`,
    );
  }
  if (Math.round(voucher.amount) !== Math.round(target.amount)) {
    return error(`Số tiền ${voucher.amount}, mong đợi ${target.amount}`);
  }
  const keep = rows.get(target.keepVoucherCode);
  if (!keep || keep.isDeleted || !ALIVE_STATUSES.includes(keep.status)) {
    return error(`Phiếu giữ ${target.keepVoucherCode} không còn hiệu lực`);
  }
  if (!keep.erpBankTransactionId) {
    return error(`Phiếu giữ ${target.keepVoucherCode} chưa gắn sao kê`);
  }
  if (!target.keepInOtherCase && keep.caseCode !== target.caseCode) {
    return error(`Phiếu giữ thuộc ${keep.caseCode}, khác ${target.caseCode}`);
  }
  if (voucher.status === 'CANCELLED') {
    return { target, voucher, action: 'SKIP_ALREADY', reason: 'Đã hủy' };
  }
  if (!ALIVE_STATUSES.includes(voucher.status)) {
    return error(`Trạng thái ${voucher.status}, chỉ hủy phiếu PAID`);
  }
  return { target, voucher, action: 'CANCEL' };
}

export function planDuplicateCancellations(
  targets: DuplicateTarget[],
  rows: VoucherRow[],
): CancelPlanItem[] {
  const byCode = new Map(rows.map((r) => [r.voucherCode, r]));
  return targets.map((t) => check(t, byCode));
}
