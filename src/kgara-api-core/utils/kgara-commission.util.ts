/**
 * Quy tắc 3 loại hoa hồng KGara của V1. Hàm thuần; bản SQL cùng quy tắc ở `kgara-commission.sql.ts`
 * (sửa một bên phải sửa bên kia, kiểm bằng `kgara-commission.parity.spec.ts`).
 *
 * V1 tính lúc đọc: cột `kgara_*` giữ số KGara ghi nhận. Chỉ phiếu hoàn thành có hoa hồng.
 * - HH chung (`TienFeedback`) CHƯA nằm trong chi phí KGara ghi nhận: cộng vào chi phí, trừ khỏi lãi.
 * - HH giám định viên (`TienHoaHongBaoHiem`) và môi giới (`TienHoaHongMoiGioi`) ĐÃ nằm trong chi phí.
 */
import {
  PAYMENT_CONTENT_ASSESSOR_COMMISSION,
  PAYMENT_CONTENT_BROKER_COMMISSION,
  PAYMENT_CONTENT_GENERAL_COMMISSION,
} from '../helpers/garage-cashflow-payment-rules';
import { KGARA_STATUS_COMPLETED } from '../helpers/kgara-completion-date.helper';

export const KGARA_COMMISSION_KEYS = {
  general: 'TienFeedback',
  assessor: 'TienHoaHongBaoHiem',
  broker: 'TienHoaHongMoiGioi',
} as const;

/** Chuỗi được coi là số tiền; bản SQL dùng cùng mẫu. */
export const COMMISSION_NUMBER_PATTERN = '^[0-9]+(\\.[0-9]+)?$';
/** Sai số làm tròn khi so tiền (đồng). */
export const COMMISSION_MONEY_TOLERANCE = 1;

export type CommissionKind = keyof typeof KGARA_COMMISSION_KEYS;

export const COMMISSION_KINDS: readonly CommissionKind[] = [
  'broker',
  'assessor',
  'general',
];

/**
 * Loại nằm trong công nợ phải trả. HH chung tạm đứng ngoài: KGara chưa ghi nhận khoản phải trả,
 * chờ kế toán xác nhận. Phiếu chi 6.3 vẫn ghi nhận được nhưng không trừ vào công nợ.
 */
export const PAYABLE_COMMISSION_KINDS: readonly CommissionKind[] = [
  'broker',
  'assessor',
];

/** Nội dung phiếu chi trả từng loại hoa hồng. */
export const COMMISSION_VOUCHER_CONTENTS: Record<CommissionKind, string> = {
  broker: PAYMENT_CONTENT_BROKER_COMMISSION,
  assessor: PAYMENT_CONTENT_ASSESSOR_COMMISSION,
  general: PAYMENT_CONTENT_GENERAL_COMMISSION,
};

/** Giá trị cột `commission_type` của `commission_settlements_garage`. */
export const COMMISSION_SETTLEMENT_TYPES = {
  general: 'GENERAL',
  assessor: 'ASSESSOR',
  broker: 'BROKER',
} as const;

/**
 * Cách ghi nhận hoa hồng đã trả từ dữ liệu cũ: `WITHIN_PAID` đã nằm trong tiền chi thường (không đổi
 * tổng đã trả); `OUTSIDE` trả ngoài, cộng thêm vào đã trả.
 */
export const COMMISSION_SETTLEMENT_METHODS = {
  withinPaid: 'WITHIN_PAID',
  outside: 'OUTSIDE',
} as const;

export interface KgaraCommissions {
  general: number;
  assessor: number;
  broker: number;
}

export interface CommissionCaseLike {
  tinhTrangDichVu?: number | null;
  rawData?: object | null;
}

const NONE: Readonly<KgaraCommissions> = {
  general: 0,
  assessor: 0,
  broker: 0,
};

const round2 = (n: number): number => Math.round(n * 100) / 100;

function amountOf(value: unknown): number {
  if (typeof value !== 'number' && typeof value !== 'string') return 0;
  const text = String(value);
  return new RegExp(COMMISSION_NUMBER_PATTERN).test(text) ? Number(text) : 0;
}

/** Số KGara đang ghi, không xét tình trạng phiếu. */
export function readKgaraCommissionAmounts(
  kase: CommissionCaseLike | null | undefined,
): KgaraCommissions {
  const raw = (kase?.rawData ?? {}) as Record<string, unknown>;
  return {
    general: amountOf(raw[KGARA_COMMISSION_KEYS.general]),
    assessor: amountOf(raw[KGARA_COMMISSION_KEYS.assessor]),
    broker: amountOf(raw[KGARA_COMMISSION_KEYS.broker]),
  };
}

/** Hoa hồng tính tiền: chỉ phiếu hoàn thành. */
export function getKgaraCommissions(
  kase: CommissionCaseLike | null | undefined,
): KgaraCommissions {
  return Number(kase?.tinhTrangDichVu) === KGARA_STATUS_COMPLETED
    ? readKgaraCommissionAmounts(kase)
    : { ...NONE };
}

/** Chi phí hiển thị từ chi phí KGara ghi nhận; chưa ghi nhận thì vẫn trống. */
export function adjustRecordedCost<T extends number | null | undefined>(
  recordedCost: T,
  commissions: KgaraCommissions,
): number | T {
  if (recordedCost === null || recordedCost === undefined) return recordedCost;
  return round2(Number(recordedCost) + commissions.general);
}

/** Lãi hiển thị từ lãi KGara ghi nhận; doanh thu không đổi. */
export function adjustRecordedProfit<T extends number | null | undefined>(
  recordedProfit: T,
  commissions: KgaraCommissions,
): number | T {
  if (recordedProfit === null || recordedProfit === undefined) {
    return recordedProfit;
  }
  return round2(Number(recordedProfit) - commissions.general);
}

export interface ReceivableSplit {
  dueKH: number;
  dueBH: number;
}

/**
 * KGara trừ HH chung khỏi phần khách hoặc bảo hiểm trả nhưng chưa cho biết bên nào đóng khoản đó.
 * Khi KH + BH + HH chung = tổng thì trả về HH chung để hiện dòng "chưa phân bên"; phần KH, BH giữ
 * đúng số KGara (không vào công nợ đối tác, không làm căn cứ xuất hóa đơn). Lệch kiểu khác trả 0.
 */
export function getUnassignedGeneralCommission(
  split: ReceivableSplit,
  totalReceivable: number,
  commissions: KgaraCommissions,
): number {
  const { general } = commissions;
  const gap = split.dueKH + split.dueBH + general - totalReceivable;
  return general > 0 && Math.abs(gap) <= COMMISSION_MONEY_TOLERANCE
    ? general
    : 0;
}

export interface CommissionVoucherLike {
  voucherType?: string | null;
  paymentStatus?: string | null;
  paymentContent?: string | null;
  amount?: number | string | null;
}

/** Loại hoa hồng mà nội dung phiếu chi trả; `null` nếu không phải 6.1, 6.2, 6.3. */
export function getKgaraCommissionKind(
  content?: string | null,
): CommissionKind | null {
  return (
    COMMISSION_KINDS.find(
      (kind) => COMMISSION_VOUCHER_CONTENTS[kind] === content,
    ) ?? null
  );
}

export interface CommissionSettlementLike {
  commissionType: string;
  method: string;
  amount?: number | string | null;
  isDeleted?: boolean | null;
}

const sumAmounts = (
  rows: readonly { amount?: number | string | null }[],
): number =>
  round2(rows.reduce((total, row) => total + (Number(row.amount) || 0), 0));

const byKind = (pick: (kind: CommissionKind) => number): KgaraCommissions => ({
  general: pick('general'),
  assessor: pick('assessor'),
  broker: pick('broker'),
});

/** Cộng phiếu chi hoa hồng ĐÃ CHI của MỘT vụ việc theo từng loại. */
export function sumPaidCommissionVouchers(
  vouchers: readonly CommissionVoucherLike[],
): KgaraCommissions {
  return byKind((kind) =>
    sumAmounts(
      vouchers.filter(
        (v) =>
          v.voucherType === 'PAYMENT' &&
          v.paymentStatus === 'PAID' &&
          v.paymentContent === COMMISSION_VOUCHER_CONTENTS[kind],
      ),
    ),
  );
}

export interface CommissionSettlementSums {
  withinPaid: KgaraCommissions;
  outside: KgaraCommissions;
}

/** Cộng khoản ghi nhận từ dữ liệu cũ (chưa xóa) của MỘT vụ việc. */
export function sumCommissionSettlements(
  rows: readonly CommissionSettlementLike[],
): CommissionSettlementSums {
  const sum = (method: string) =>
    byKind((kind) =>
      sumAmounts(
        rows.filter(
          (r) =>
            !r.isDeleted &&
            r.method === method &&
            r.commissionType === COMMISSION_SETTLEMENT_TYPES[kind],
        ),
      ),
    );
  return {
    withinPaid: sum(COMMISSION_SETTLEMENT_METHODS.withinPaid),
    outside: sum(COMMISSION_SETTLEMENT_METHODS.outside),
  };
}

export interface CommissionPaidInput {
  vouchers?: readonly CommissionVoucherLike[];
  settlements?: readonly CommissionSettlementLike[];
}

export interface CommissionPaid extends KgaraCommissions {
  /** Tổng đã trả của 3 loại, gồm cả phần nằm trong tiền chi thường. */
  total: number;
  /** Phần cộng thêm vào "đã chi" bên cạnh tổng settlement PAYMENT của vụ việc. */
  addedToPaid: number;
}

/**
 * Hoa hồng đã trả của các loại nằm trong công nợ (HH chung luôn 0). Mỗi loại: phần `WITHIN_PAID` đã
 * nằm trong tiền chi thường; phiếu chi đúng loại và khoản `OUTSIDE` cộng thêm, tối đa bằng phần còn lại.
 */
export function allocateCommissionPaid(
  kase: CommissionCaseLike | null | undefined,
  input: CommissionPaidInput = {},
): CommissionPaid {
  const commissions = getKgaraCommissions(kase);
  const vouchers = sumPaidCommissionVouchers(input.vouchers ?? []);
  const sums = sumCommissionSettlements(input.settlements ?? []);
  const payable = (kind: CommissionKind) =>
    PAYABLE_COMMISSION_KINDS.includes(kind) ? commissions[kind] : 0;

  const within = byKind((kind) =>
    Math.min(sums.withinPaid[kind], payable(kind)),
  );
  const added = byKind((kind) => {
    const open = round2(payable(kind) - within[kind]);
    const paid = round2(vouchers[kind] + sums.outside[kind]);
    return Math.max(0, Math.min(paid, open));
  });
  const paid = byKind((kind) => round2(within[kind] + added[kind]));
  const total = (value: KgaraCommissions) =>
    round2(value.general + value.assessor + value.broker);
  return { ...paid, total: total(paid), addedToPaid: total(added) };
}
