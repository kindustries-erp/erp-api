/**
 * Hoa hồng theo đơn lấy từ KGara của V2. Hàm thuần.
 * - HH chung (`TienFeedback`) CHƯA nằm trong chi phí KGara ghi nhận: cộng vào chi phí, trừ khỏi lãi.
 * - HH giám định viên (`TienHoaHongBaoHiem`) và môi giới (`TienHoaHongMoiGioi`) ĐÃ nằm trong chi phí.
 * - Tạm thời (chờ kế toán xác nhận): HH chung không vào công nợ phải trả và không cộng vào phần phải
 *   thu của khách hay bảo hiểm.
 */
import { CaseStatus } from '../entities/case-garage.enums';
import {
  isInternalPaymentApplied,
  type InternalPaymentQuote,
} from './internal-payment.rules';

const KEYS = {
  general: 'TienFeedback',
  assessor: 'TienHoaHongBaoHiem',
  broker: 'TienHoaHongMoiGioi',
} as const;

/** Chuỗi được coi là số tiền; SQL trong `legacy-source/` dùng cùng mẫu. */
export const COMMISSION_AMOUNT_PATTERN = '^[0-9]+(\\.[0-9]+)?$';
const AMOUNT_PATTERN = new RegExp(COMMISSION_AMOUNT_PATTERN);
const TOLERANCE = 1;

/** Mốc theo dõi công nợ garage (giờ Việt Nam): phiếu hoàn thành trước mốc coi như đã xong. */
export const CASE_DEBT_BASELINE_DATE = '2026-07-01';

/**
 * Loại hoa hồng nằm trong công nợ phải trả: khóa KGara, nội dung phiếu chi và loại của khoản ghi nhận
 * từ dữ liệu cũ. HH chung tạm không có ở đây.
 */
export const CASE_PAYABLE_COMMISSIONS = [
  {
    settlementType: 'BROKER',
    rawKey: KEYS.broker,
    voucherContent: '6.1. HH môi giới',
  },
  {
    settlementType: 'ASSESSOR',
    rawKey: KEYS.assessor,
    voucherContent: '6.2. HH giám định viên',
  },
] as const;

export interface CaseCommissions {
  general: number;
  assessor: number;
  broker: number;
}

function amountOf(value: unknown): number {
  if (typeof value !== 'number' && typeof value !== 'string') return 0;
  const text = String(value);
  return AMOUNT_PATTERN.test(text) ? Number(text) : 0;
}

/** Hoa hồng ghi trên payload KGara, không xét tình trạng phiếu. */
export function readCaseCommissions(
  raw: Record<string, unknown> | null | undefined,
): CaseCommissions {
  return {
    general: amountOf(raw?.[KEYS.general]),
    assessor: amountOf(raw?.[KEYS.assessor]),
    broker: amountOf(raw?.[KEYS.broker]),
  };
}

/** Chỉ phiếu hoàn thành có hoa hồng tính tiền. */
export function getCaseCommissions(
  status: CaseStatus,
  raw: Record<string, unknown> | null | undefined,
): CaseCommissions {
  return status === CaseStatus.COMPLETED
    ? readCaseCommissions(raw)
    : { general: 0, assessor: 0, broker: 0 };
}

export interface CaseCommissionHolder {
  /** HH chung đã lưu trên `cases_garage`. */
  kgaraCommissionAmount?: string | number | null;
  overrides?: Record<string, unknown> | null;
  quoteDetail?: InternalPaymentQuote | null;
}

/**
 * HH chung (nội bộ thanh toán) đang nằm trong `cost` của phiếu. Chi phí đã sửa đè ở V2 của phiếu cũ thì không
 * tách; phiếu đã theo cách Nội bộ thanh toán thì chi phí luôn gồm khoản này nên luôn tách. Bản SQL cùng quy tắc ở `helpers/case-payable.sql.ts`.
 */
export function generalCommissionInCost(row: CaseCommissionHolder): number {
  return row.overrides?.cost && !isInternalPaymentApplied(row.quoteDetail)
    ? 0
    : Number(row.kgaraCommissionAmount) || 0;
}

/**
 * KGara trừ HH chung khỏi phần khách hoặc bảo hiểm trả nhưng không cho biết bên nào. Khi
 * KH + BH + HH chung = tổng thì trả về HH chung (dòng "chưa phân bên"); ngoài ra trả 0.
 */
export function unassignedGeneralCommission(input: {
  customerDue: number | null;
  insurerDue: number | null;
  totalWithTax: number | null;
  general: number;
}): number {
  const { customerDue, insurerDue, totalWithTax, general } = input;
  if (general <= 0 || totalWithTax === null) return 0;
  if (customerDue === null && insurerDue === null) return 0;
  const gap = (customerDue ?? 0) + (insurerDue ?? 0) + general - totalWithTax;
  return Math.abs(gap) <= TOLERANCE ? general : 0;
}

/** HH chung bằng đúng HH giám định viên hoặc môi giới: có thể một khoản bị nhập hai lần. */
export const hasDuplicateCommission = (c: CaseCommissions): boolean =>
  c.general > 0 &&
  [c.assessor, c.broker].some((a) => Math.abs(a - c.general) <= TOLERANCE);

/** TK 1543 trên sổ khác tổng HH giám định viên và môi giới của phiếu. */
export const ledgerCommissionDiffers = (
  c: CaseCommissions,
  account1543: number,
): boolean => Math.abs(account1543 - c.assessor - c.broker) > TOLERANCE;

export interface LedgerCommissionSplit {
  assessor: number;
  broker: number;
}

/**
 * Tách TK 1543 thành HH giám định viên và môi giới theo số trên phiếu. Sổ không bằng tổng hai khoản,
 * hoặc phiếu không có số, thì trả null: giữ một dòng hoa hồng gộp, không đoán.
 */
export function splitLedgerCommission(
  perCase: { assessor: number | null; broker: number | null } | null,
  account1543: number,
): LedgerCommissionSplit | null {
  if (!perCase) return null;
  const c = {
    general: 0,
    assessor: perCase.assessor ?? 0,
    broker: perCase.broker ?? 0,
  };
  return ledgerCommissionDiffers(c, account1543)
    ? null
    : { assessor: c.assessor, broker: c.broker };
}

/**
 * Phần HH giám định viên, môi giới được tách khỏi dòng nợ NCC trên sổ nợ. Trả null (giữ một dòng NCC)
 * khi không có bút toán để đối chiếu, TK 1543 khác số trên phiếu, không có hoa hồng, hoặc hoa hồng
 * lớn hơn số phải trả.
 */
export function resolveLedgerCommissionLines(input: {
  commissions: CaseCommissions;
  /** Null khi phiếu không có bút toán. */
  account1543: number | null;
  payable: number;
}): LedgerCommissionSplit | null {
  const { commissions, account1543, payable } = input;
  if (account1543 === null) return null;
  const split = splitLedgerCommission(commissions, account1543);
  if (!split) return null;
  const total = split.assessor + split.broker;
  return total > 0 && total <= payable + TOLERANCE ? split : null;
}

/** HH chung trong chi phí của một dòng đã tính: phần chi phí không thuộc số phải trả. */
export const commissionOutsidePayable = (row: {
  cost: number | null;
  payableAmount: number | null;
}): number => (row.cost ?? 0) - (row.payableAmount ?? 0);
