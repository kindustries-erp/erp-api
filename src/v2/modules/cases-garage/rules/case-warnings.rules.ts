/**
 * Cảnh báo dữ liệu được LƯU vào `cases_garage.data_warnings` khi chiếu phiếu. Hàm thuần.
 * Cảnh báo phụ thuộc thu chi (thu dư, chi dư, nghi trùng) tính lúc đọc, không nằm ở đây.
 */
import { CaseStatus } from '../entities/case-garage.enums';
import {
  CASE_DEBT_BASELINE_DATE,
  getCaseCommissions,
  hasDuplicateCommission,
  ledgerCommissionDiffers,
  unassignedGeneralCommission,
} from './case-commission.rules';
import {
  CaseGrossProfitSource,
  differs,
  hasKgaraDetail,
  RawPayload,
  resolveReceivable,
  summarizeJournal,
  toAmount,
} from './case-money.rules';

export enum CaseDataWarning {
  /** Chưa tải chi tiết từ KGara. */
  NO_DETAIL = 'NO_DETAIL',
  /** Tổng tiền đầu phiếu không khớp: cần đồng bộ lại chi tiết. */
  HEADER_STALE = 'HEADER_STALE',
  /** Phần khách và bảo hiểm không khớp tổng. */
  SPLIT_MISMATCH = 'SPLIT_MISMATCH',
  /** Doanh thu trên sổ khác chi tiết phiếu. */
  REVENUE_MISMATCH = 'REVENUE_MISMATCH',
  /** Chi phí lãi gộp khác tổng bút toán. */
  COST_MISMATCH = 'COST_MISMATCH',
  /** Có hàng nhưng chưa có chi phí hàng. */
  COST_MISSING = 'COST_MISSING',
  /** HH chung bằng đúng HH giám định viên hoặc môi giới. */
  COMMISSION_DUPLICATE = 'COMMISSION_DUPLICATE',
  /** TK 1543 khác tổng HH giám định viên và môi giới. */
  COMMISSION_LEDGER_MISMATCH = 'COMMISSION_LEDGER_MISMATCH',
  /**
   * Hoàn thành từ mốc công nợ mà có HH chung: khoản xưởng hỗ trợ khách, khách không trả nhưng hóa đơn
   * đã gồm khoản này. Cờ tạm để quay lại xử lý; không đổi số tiền.
   */
  SUPPORT_PENDING = 'SUPPORT_PENDING',
}

export interface CaseWarningLine {
  productTypeCode: string | null;
  amountBeforeTax: unknown;
  costAllocationType: string | null;
}

export interface CaseWarningInput {
  status: CaseStatus;
  raw: RawPayload;
  grossProfit: CaseGrossProfitSource | null | undefined;
  /** Dòng hạng mục còn hiệu lực. */
  lines: readonly CaseWarningLine[];
  /** Ngày hoàn thành; dùng cho cảnh báo theo mốc công nợ. */
  completedAt?: Date | string | null;
}

function headerWarnings(raw: RawPayload): CaseDataWarning[] {
  if (!hasKgaraDetail(raw)) return [CaseDataWarning.NO_DETAIL];
  const found: CaseDataWarning[] = [];
  const gross = toAmount(raw?.TienCoThue);
  const total = toAmount(raw?.TongTienThanhToan) as number;
  const discount = toAmount(raw?.TienChietKhau) ?? 0;
  if (gross !== null && differs(total, gross - discount)) {
    found.push(CaseDataWarning.HEADER_STALE);
  }
  return found;
}

/** Phần chênh đúng bằng HH chung là "chưa phân bên", không phải lệch phần chia. */
function splitWarnings({ status, raw }: CaseWarningInput): CaseDataWarning[] {
  const r = resolveReceivable(raw);
  if (r.totalWithTax === null) return [];
  const unassigned = unassignedGeneralCommission({
    customerDue: r.customerReceivable,
    insurerDue: r.insurerReceivable,
    totalWithTax: r.totalWithTax,
    general: getCaseCommissions(status, raw ?? null).general,
  });
  const split =
    (r.customerReceivable ?? 0) + (r.insurerReceivable ?? 0) + unassigned;
  return differs(split, r.totalWithTax) ? [CaseDataWarning.SPLIT_MISMATCH] : [];
}

const hasGoods = (lines: readonly CaseWarningLine[]) =>
  lines.some(
    (l) =>
      l.productTypeCode?.trim().toUpperCase() === 'PT' &&
      (toAmount(l.amountBeforeTax) ?? 0) > 0,
  );

/** Doanh thu và chi phí chỉ ghi nhận khi hoàn thành nên chỉ kiểm phiếu hoàn thành. */
function resultWarnings(input: CaseWarningInput): CaseDataWarning[] {
  if (input.status !== CaseStatus.COMPLETED) return [];
  const { raw, grossProfit, lines } = input;
  const journal = summarizeJournal(grossProfit?.journalItems);
  const found: CaseDataWarning[] = [];

  const booked = toAmount(grossProfit?.revenue);
  const goodsTotal = toAmount(raw?.TongTienHang);
  if (
    booked !== null &&
    goodsTotal !== null &&
    hasKgaraDetail(raw) &&
    differs(booked - (journal?.discount ?? 0), goodsTotal)
  ) {
    found.push(CaseDataWarning.REVENUE_MISMATCH);
  }

  const bookedCost = toAmount(grossProfit?.cost);
  if (journal && bookedCost !== null && differs(bookedCost, journal.total)) {
    found.push(CaseDataWarning.COST_MISMATCH);
  }

  const commissions = getCaseCommissions(input.status, raw ?? null);
  if (hasDuplicateCommission(commissions)) {
    found.push(CaseDataWarning.COMMISSION_DUPLICATE);
  }
  // Không có bút toán thì không có gì để đối chiếu.
  if (journal && ledgerCommissionDiffers(commissions, journal.commission)) {
    found.push(CaseDataWarning.COMMISSION_LEDGER_MISMATCH);
  }

  // Phiếu chỉ có công thì không cần chi phí; có hàng thì phải có chi phí hàng.
  if (
    hasGoods(lines) &&
    !journal?.goodsCost &&
    !lines.some((l) => l.costAllocationType === 'MANUAL_ERP')
  ) {
    found.push(CaseDataWarning.COST_MISSING);
  }
  return found;
}

/** Ngày (giờ Việt Nam) dạng `YYYY-MM-DD`; không đọc được thì null. */
function vnDate(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const t = new Date(value).getTime();
  if (Number.isNaN(t)) return null;
  return new Date(t + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function supportWarnings(input: CaseWarningInput): CaseDataWarning[] {
  if (getCaseCommissions(input.status, input.raw ?? null).general <= 0) {
    return [];
  }
  const day = vnDate(input.completedAt);
  return day && day >= CASE_DEBT_BASELINE_DATE
    ? [CaseDataWarning.SUPPORT_PENDING]
    : [];
}

export function resolveDataWarnings(
  input: CaseWarningInput,
): CaseDataWarning[] {
  return [
    ...headerWarnings(input.raw),
    ...splitWarnings(input),
    ...resultWarnings(input),
    ...supportWarnings(input),
  ];
}
