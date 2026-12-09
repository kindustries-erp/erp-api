/**
 * Kế hoạch dọn phiếu thu không sao kê và gỡ sao kê vay vốn (Plan A, KINDU-3911). Hàm thuần, không đụng DB:
 * nhận sự thật đã đọc từ DB, trả về hành động hoặc lỗi.
 * Phiếu LEGACY không sửa qua `updateVoucher`; script ghi SQL trong một transaction rồi `syncCase`.
 */

export interface CancelReceiptTarget {
  caseCode: string;
  voucherCode: string;
  amount: number;
  /** Mặc định `RECEIPT`; `PAYMENT` cho phiếu chi tay không có thật (làm sạch cặp thu/chi tay). */
  voucherType?: 'RECEIPT' | 'PAYMENT';
}

export interface LoanUnlinkTarget {
  caseCode: string;
  voucherCode: string;
  amount: number;
  /** Mã tham chiếu dòng sao kê của người cho vay. */
  bankRef: string;
  invoiceNo: string;
}

export interface ReceiptState {
  caseCode: string;
  voucherType: string;
  status: string;
  amount: number;
  /** Phiếu hoặc settlement của phiếu đã gắn dòng sao kê. */
  hasBankStatement: boolean;
  /** Phân bổ không phải LEGACY còn hiệu lực của phiếu. */
  nativeAllocations: number;
}

export type CancelPlan =
  | { action: 'CANCEL' }
  | { action: 'SKIP'; reason: string }
  | { action: 'ERROR'; reason: string };

const same = (a: number, b: number): boolean => Math.abs(a - b) < 0.005;

function common(
  target: {
    caseCode: string;
    voucherCode: string;
    amount: number;
    voucherType?: 'RECEIPT' | 'PAYMENT';
  },
  state: ReceiptState | null,
): CancelPlan | null {
  if (!state) return { action: 'ERROR', reason: 'Không thấy phiếu' };
  if (state.caseCode !== target.caseCode)
    return {
      action: 'ERROR',
      reason: `Phiếu thuộc ${state.caseCode}, mong đợi ${target.caseCode}`,
    };
  const expectedType = target.voucherType ?? 'RECEIPT';
  if (state.voucherType !== expectedType)
    return {
      action: 'ERROR',
      reason: `Không phải phiếu ${expectedType === 'RECEIPT' ? 'thu' : 'chi'}`,
    };
  if (state.status === 'CANCELLED') return { action: 'SKIP', reason: 'Đã hủy' };
  if (state.status !== 'PAID')
    return { action: 'ERROR', reason: `Trạng thái ${state.status}, cần PAID` };
  if (!same(state.amount, target.amount))
    return {
      action: 'ERROR',
      reason: `Số tiền ${state.amount}, mong đợi ${target.amount}`,
    };
  if (state.nativeAllocations > 0)
    return {
      action: 'ERROR',
      reason: 'Có phân bổ native còn hiệu lực, không hủy bằng SQL',
    };
  return null;
}

/** Hủy phiếu thu đã thu mà không có sao kê. Phiếu đã gắn sao kê thì không bao giờ hủy ở đây. */
export function planCancelReceipt(
  target: CancelReceiptTarget,
  state: ReceiptState | null,
): CancelPlan {
  const stop = common(target, state);
  if (stop) return stop;
  if (state!.hasBankStatement)
    return { action: 'ERROR', reason: 'Phiếu đã gắn sao kê, không hủy' };
  return { action: 'CANCEL' };
}

/** Gỡ phiếu thu gắn dòng sao kê vay vốn: khác trường hợp trên ở chỗ phiếu đang gắn sao kê. */
export function planLoanUnlink(
  target: LoanUnlinkTarget,
  state: ReceiptState | null,
  netoffRows: number,
): CancelPlan {
  if (state && state.status === 'CANCELLED')
    return netoffRows === 0
      ? { action: 'SKIP', reason: 'Đã gỡ' }
      : { action: 'CANCEL' };
  const stop = common(target, state);
  if (stop) return stop;
  if (!state!.hasBankStatement)
    return { action: 'ERROR', reason: 'Phiếu không gắn sao kê nào' };
  return { action: 'CANCEL' };
}
