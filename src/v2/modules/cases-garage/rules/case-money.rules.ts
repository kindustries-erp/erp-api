/**
 * Quy tắc tính tiền vụ việc garage của V2 (bản đã duyệt: `money-rules.md`). Hàm thuần.
 * Đầu vào chỉ gồm khóa gốc trong payload KGara, bảng lãi gộp, dòng hạng mục và cấn trừ ERP;
 * không nhận cột V1 đã tính sẵn.
 */
import { CaseStatus } from '../entities/case-garage.enums';
import { getCaseCommissions } from './case-commission.rules';

export type RawPayload = Record<string, unknown> | null | undefined;

/** Sai số làm tròn chấp nhận được khi so hai số tiền (đồng). */
export const MONEY_TOLERANCE = 1;
export const differs = (a: number, b: number): boolean =>
  Math.abs(a - b) > MONEY_TOLERANCE;

export const toAmount = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const round2 = (n: number): number => Math.round(n * 100) / 100;
const excess = (a: number, b: number): number => Math.max(0, round2(a - b));

/** Phiếu đã tải chi tiết từ KGara thì payload có `TongTienThanhToan`. */
export const hasKgaraDetail = (raw: RawPayload): boolean =>
  toAmount(raw?.TongTienThanhToan) !== null;

export interface CaseReceivable {
  /** Sau chiết khấu, gồm VAT; null khi payload không có số nào. */
  totalWithTax: number | null;
  vatAmount: number | null;
  insurerReceivable: number | null;
  customerReceivable: number | null;
}

function insurerShare(raw: Record<string, unknown>): number {
  const stated = toAmount(raw.TienThanhToanBH);
  if (stated !== null) return stated;
  const approved = toAmount(raw.TienBaoHiemDuyet) ?? 0;
  return raw.XeLamBaoHiem === true && approved > 0 ? approved : 0;
}

export function resolveReceivable(raw: RawPayload): CaseReceivable {
  const detail = hasKgaraDetail(raw);
  const totalWithTax = toAmount(
    detail ? raw?.TongTienThanhToan : raw?.TienCoThue,
  );
  const vatAmount = detail ? toAmount(raw?.TienThue) : null;
  if (!raw || totalWithTax === null) {
    return {
      totalWithTax,
      vatAmount,
      insurerReceivable: null,
      customerReceivable: null,
    };
  }
  const insurerReceivable = insurerShare(raw);
  const customerReceivable =
    toAmount(raw.TienThanhToanKH) ??
    (raw.XeLamBaoHiem === true
      ? excess(totalWithTax, insurerReceivable)
      : totalWithTax);
  return { totalWithTax, vatAmount, insurerReceivable, customerReceivable };
}

export interface JournalSummary {
  /** Tổng mọi bút toán. */
  total: number;
  /** TK 521: giảm trừ doanh thu (chiết khấu). */
  discount: number;
  /** TK 1541 (xuất kho) và 1542 (thuê ngoài). */
  goodsCost: number;
  /** TK 1541. */
  parts: number;
  /** TK 1542. */
  outsource: number;
  /** TK 1543: hoa hồng. */
  commission: number;
}

const JOURNAL_BUCKETS: Record<
  string,
  'discount' | 'parts' | 'outsource' | 'commission'
> = {
  '521': 'discount',
  '1541': 'parts',
  '1542': 'outsource',
  '1543': 'commission',
};

/** Tổng hợp `journal_items` của lãi gộp; không có bút toán thì null. */
export function summarizeJournal(items: unknown): JournalSummary | null {
  if (!Array.isArray(items) || items.length === 0) return null;
  const sum = {
    total: 0,
    discount: 0,
    parts: 0,
    outsource: 0,
    commission: 0,
  };
  for (const item of items as Record<string, unknown>[]) {
    const amount = Math.max(0, toAmount(item?.ChiPhi ?? item?.GiaTriTien) ?? 0);
    const account =
      typeof item?.TaiKhoanNoCode === 'string'
        ? item.TaiKhoanNoCode.trim()
        : '';
    sum.total += amount;
    if (Object.hasOwn(JOURNAL_BUCKETS, account)) {
      sum[JOURNAL_BUCKETS[account]] += amount;
    }
  }
  return { ...sum, goodsCost: sum.parts + sum.outsource };
}

export interface CaseCostBreakdown {
  parts: number;
  outsource: number;
  commission: number;
  /** Bút toán chi phí ở tài khoản khác. */
  other: number;
  /** HH chung nằm trong chi phí nhưng không có bút toán trên sổ. */
  generalCommission: number;
  /** Chi phí trừ bút toán chi phí và HH chung; khác 0 khi sổ không khớp hoặc đã sửa đè. */
  unreconciled: number;
}

/** Tách chi phí đã ghi nhận theo bút toán. Chưa ghi nhận chi phí hoặc không có bút toán thì null. */
export function resolveCostBreakdown(
  cost: number | null,
  items: unknown,
  generalCommission = 0,
): CaseCostBreakdown | null {
  const journal = summarizeJournal(items);
  if (cost === null || !journal) return null;
  const { parts, outsource, commission, discount, total } = journal;
  const booked = total - discount;
  return {
    parts: round2(parts),
    outsource: round2(outsource),
    commission: round2(commission),
    other: round2(booked - parts - outsource - commission),
    generalCommission: round2(generalCommission),
    unreconciled: round2(cost - booked - generalCommission),
  };
}

export interface CaseGrossProfitSource {
  revenue: unknown;
  cost: unknown;
  journalItems: unknown;
}

export interface CaseResult {
  revenue: number | null;
  cost: number | null;
  profit: number | null;
}

const NO_RESULT: CaseResult = { revenue: null, cost: null, profit: null };

/** Chỉ phiếu hoàn thành mới ghi nhận. Dùng chung cho phiếu đồng bộ và phiếu nhập tay. */
export function recognizeResult(
  status: CaseStatus,
  revenue: number | null,
  cost: number,
): CaseResult {
  if (status !== CaseStatus.COMPLETED) return NO_RESULT;
  return {
    revenue: revenue === null ? null : round2(revenue),
    cost: round2(cost),
    profit: revenue === null ? null : round2(revenue - cost),
  };
}

/**
 * Phiếu đồng bộ: chiết khấu (TK 521) giảm doanh thu và không phải chi phí; HH chung KGara chưa ghi
 * vào chi phí nên cộng thêm.
 */
export function resolveSyncedResult(
  status: CaseStatus,
  raw: RawPayload,
  grossProfit: CaseGrossProfitSource | null | undefined,
  general = getCaseCommissions(status, raw ?? null).general,
): CaseResult {
  const discount = summarizeJournal(grossProfit?.journalItems)?.discount ?? 0;
  const booked = toAmount(grossProfit?.revenue);
  const revenue =
    booked !== null ? booked - discount : toAmount(raw?.TongTienHang);
  const bookedCost = toAmount(grossProfit?.cost);
  const recorded = bookedCost !== null ? bookedCost - discount : 0;
  return recognizeResult(status, revenue, recorded + general);
}

/** Biên lãi (%), một chữ số thập phân; doanh thu không dương thì để trống. */
export const marginPercent = (r: CaseResult): number | null =>
  r.revenue !== null && r.revenue > 0 && r.profit !== null
    ? Math.round((r.profit / r.revenue) * 1000) / 10
    : null;

export interface CaseCollection {
  paid: number;
  /** Để trống khi phiếu chưa hoàn thành (báo giá, đang làm, đã hủy). */
  outstanding: number | null;
  overCollected: number;
}

/** Đã thu chỉ tính tổng cấn trừ RECEIPT trên ERP. */
export function resolveCollection(
  status: CaseStatus,
  totalWithTax: number | null,
  receipts: number,
): CaseCollection {
  const total = totalWithTax ?? 0;
  return {
    paid: round2(receipts),
    outstanding:
      status === CaseStatus.COMPLETED ? excess(total, receipts) : null,
    overCollected: excess(receipts, total),
  };
}

export interface CasePayable {
  /** Số phải trả; để trống khi chưa ghi nhận chi phí. */
  payableAmount: number | null;
  paidOut: number;
  /** Để trống khi chưa ghi nhận chi phí (phiếu chưa hoàn thành). */
  remainingPayable: number | null;
  overPaid: number | null;
}

/** `outsidePayable`: phần chi phí tạm không vào công nợ (HH chung). */
export function resolvePayable(
  cost: number | null,
  payments: number,
  outsidePayable = 0,
): CasePayable {
  const amount = cost === null ? null : excess(cost, outsidePayable);
  return {
    payableAmount: amount,
    paidOut: round2(payments),
    remainingPayable: amount === null ? null : excess(amount, payments),
    overPaid: amount === null ? null : excess(payments, amount),
  };
}

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const vnDay = (instant: Date): number =>
  Math.floor((instant.getTime() + VN_OFFSET_MS) / DAY_MS);

/** Tuổi nợ: số ngày lịch (giờ Việt Nam) từ ngày hoàn thành, chỉ khi còn phải thu. */
export function debtAgeDays(
  status: CaseStatus,
  completedAt: Date | null,
  outstanding: number,
  now: Date,
): number | null {
  if (status !== CaseStatus.COMPLETED || !completedAt || outstanding <= 0) {
    return null;
  }
  return Math.max(0, vnDay(now) - vnDay(completedAt));
}
