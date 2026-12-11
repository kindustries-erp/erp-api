/**
 * Kế hoạch gỡ liên kết dòng tiền/sao kê của phiếu thu chi garage gắn nhầm (KINDU-4109). Chỉ gỡ phiếu nằm
 * trong danh sách đã duyệt và chỉ khi phiếu đang gắn đúng dòng sao kê dự kiến. Hàm thuần, không đụng DB.
 */

export interface UnlinkTarget {
  voucherCode: string;
  caseCode: string;
  voucherType: 'RECEIPT' | 'PAYMENT';
  amount: number;
  /** Dòng sao kê/dòng tiền phiếu phải đang gắn (id `erp_bank_transactions`). */
  linkedTo: string;
}

export interface UnlinkVoucherRow {
  id: string;
  voucherCode: string;
  voucherType: string;
  status: string;
  amount: number;
  isDeleted: boolean;
  caseCode: string | null;
  erpBankTransactionId: string | null;
  cashflowManagementId: string | null;
}

export type UnlinkAction = 'UNLINK' | 'SKIP_ALREADY' | 'ERROR';

export interface UnlinkPlanItem {
  target: UnlinkTarget;
  voucher: UnlinkVoucherRow | null;
  action: UnlinkAction;
  reason?: string;
}

function check(
  target: UnlinkTarget,
  voucher: UnlinkVoucherRow | undefined,
): UnlinkPlanItem {
  const v = voucher ?? null;
  const error = (reason: string): UnlinkPlanItem => ({
    target,
    voucher: v,
    action: 'ERROR',
    reason,
  });
  if (!v) return error('Không thấy phiếu');
  if (v.isDeleted) return error('Phiếu đã bị xóa');
  if (v.voucherType !== target.voucherType) {
    return error(`Loại phiếu ${v.voucherType}, mong đợi ${target.voucherType}`);
  }
  if (v.caseCode !== target.caseCode) {
    return error(`Phiếu dịch vụ ${v.caseCode}, mong đợi ${target.caseCode}`);
  }
  if (Math.round(v.amount) !== Math.round(target.amount)) {
    return error(`Số tiền ${v.amount}, mong đợi ${target.amount}`);
  }
  if (v.status !== 'PAID') {
    return error(`Trạng thái ${v.status}, chỉ gỡ phiếu PAID`);
  }
  const linked = v.cashflowManagementId ?? v.erpBankTransactionId;
  if (!linked) {
    return { target, voucher: v, action: 'SKIP_ALREADY', reason: 'Đã gỡ' };
  }
  if (linked !== target.linkedTo) {
    return error(`Phiếu đang gắn ${linked}, mong đợi ${target.linkedTo}`);
  }
  return { target, voucher: v, action: 'UNLINK' };
}

export function planUnlinks(
  targets: UnlinkTarget[],
  rows: UnlinkVoucherRow[],
): UnlinkPlanItem[] {
  const byCode = new Map(rows.map((r) => [r.voucherCode, r]));
  return targets.map((t) => check(t, byCode.get(t.voucherCode)));
}
