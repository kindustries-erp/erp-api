/**
 * Chiết khấu đã trừ khỏi số phải thu nhưng còn bị ghi thành phiếu thu: danh sách đã duyệt và kiểm điều kiện.
 * `toAmount = 0` là hủy phiếu.
 */
export interface DiscountReceiptTarget {
  caseCode: string;
  voucherCode: string;
  fromAmount: number;
  toAmount: number;
}

export interface DiscountReceiptState {
  caseCode: string | null;
  source: string;
  status: string;
  amount: number;
  bankTxnId: string | null;
  /** Số settlement V1 của phiếu và tổng tiền của chúng. */
  settlementCount: number;
  settlementAmount: number;
  /** Phân bổ nợ NATIVE còn hiệu lực gắn theo phiếu. */
  nativeAllocations: number;
}

export type DiscountReceiptPlan =
  | { action: 'CANCEL' | 'SHRINK' | 'SKIP' }
  | { action: 'ERROR'; reason: string };

export const DISCOUNT_RECEIPT_TARGETS: readonly DiscountReceiptTarget[] = [
  ['GR-PDV2607-0017', 'DT-GARA-261019-180627', 1312010, 0],
  ['GR-PDV2607-0032', 'PT-GARA-261026-790', 2635000, 0],
  ['GR-PDV2607-0059', 'DT-GARA-261019-267391', 397500, 0],
  ['GR-PDV2607-0014', 'DT-GARA-261019-571352', 1691250, 1080000],
  ['GR-PDV2607-0022', 'DT-GARA-261019-717298', 585000, 80000],
  ['GR-PDV2607-0042', 'DT-GARA-261019-940199', 795000, 120000],
  ['GR-PDV2609-0051', 'DT-GARA-261026-005968', 3784920, 2914920],
  // Không xuất hóa đơn: chiết khấu bị ghi cả phiếu thu lẫn phiếu chi.
  ['GR-PDV2608-0035', 'MIG-20260820-88EC15', 13950000, 13000000],
  ['GR-PDV2608-0035', 'MIG-20260820-85C42B', 9650000, 8700000],
  // Phiếu chi ghi cả chiết khấu.
  ['GR-PDV2607-0014', 'PC-GARA-261024-812', 1561250, 950000],
  ['GR-PDV2607-0017', 'PC-GARA-261024-399', 9922898, 8610888],
  ['GR-PDV2607-0042', 'PC-GARA-261024-213', 1875000, 1200000],
  ['GR-PDV2607-0059', 'PC-GARA-261024-488', 947500, 550000],
].map(([caseCode, voucherCode, fromAmount, toAmount]) => ({
  caseCode: caseCode as string,
  voucherCode: voucherCode as string,
  fromAmount: fromAmount as number,
  toAmount: toAmount as number,
}));

export function planDiscountReceipt(
  target: DiscountReceiptTarget,
  state: DiscountReceiptState | null,
): DiscountReceiptPlan {
  const fail = (reason: string): DiscountReceiptPlan => ({
    action: 'ERROR',
    reason,
  });
  if (!state) return fail('Không thấy phiếu');
  if (state.caseCode !== target.caseCode)
    return fail(`Thuộc ${String(state.caseCode)}`);
  const cancel = target.toAmount === 0;
  const done = cancel
    ? state.status === 'CANCELLED' && state.settlementCount === 0
    : state.status === 'PAID' &&
      state.amount === target.toAmount &&
      state.settlementAmount === target.toAmount;
  if (done) return { action: 'SKIP' };
  if (state.source !== 'LEGACY') return fail('Không phải phiếu LEGACY');
  if (state.status !== 'PAID') return fail(`Trạng thái ${state.status}`);
  if (state.amount !== target.fromAmount)
    return fail(`Số tiền ${state.amount}, mong đợi ${target.fromAmount}`);
  if (state.bankTxnId) return fail('Đã gắn sao kê');
  if (
    state.settlementCount !== 1 ||
    state.settlementAmount !== target.fromAmount
  )
    return fail('Settlement V1 không khớp phiếu');
  if (state.nativeAllocations > 0) return fail('Có phân bổ NATIVE theo phiếu');
  return { action: cancel ? 'CANCEL' : 'SHRINK' };
}
