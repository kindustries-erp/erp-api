/**
 * Kế hoạch cấn trừ MỘT LẦN cho phiếu cũ: KGara đã ghi nhận thanh toán nhưng ERP chưa có cấn trừ thu.
 * Hàm thuần. Chỉ áp cho phiếu phát sinh trước mốc theo dõi công nợ; phiếu mới chỉ tính theo cấn trừ ERP.
 */
export const LEGACY_RECEIPT_CUTOFF = '2026-07-01';
export const LEGACY_RECEIPT_CATEGORY = 'KGARA_OPENING_PAYMENT';
export const LEGACY_RECEIPT_NOTE = 'Đã ghi nhận thanh toán trên KGara';

const TOLERANCE = 1;

export interface LegacyCaseInput {
  caseId: string;
  receiptCount: number;
  /** `TienDaThanhToan`, `TienDaThanhToanKH`, `TienDaThanhToanBH` trong payload KGara. */
  paid: number;
  paidCustomer: number;
  paidInsurer: number;
  totalWithTax: number;
  /** `YYYY-MM-DD` giờ Việt Nam. */
  issuedDate: string | null;
  completedDate: string | null;
  customerName: string | null;
  insurerName: string | null;
}

export type LegacySkipReason =
  | 'HAS_RECEIPT'
  | 'NOTHING_PAID'
  | 'NOT_LEGACY'
  | 'SPLIT_MISMATCH'
  | 'OVER_TOTAL';

export interface LegacyReceiptRow {
  caseId: string;
  settlementType: 'RECEIPT';
  sourceChannel: 'OFF_SYSTEM_MANUAL';
  paymentMethod: 'OTHER';
  payerType: 'KH' | 'BH';
  category: string;
  amount: number;
  transDate: string;
  partnerName: string | null;
  note: string;
}

export type LegacyReceiptPlan =
  | { skip: LegacySkipReason }
  | { skip: null; rows: LegacyReceiptRow[]; dateFromIssue: boolean };

export function planLegacyOpeningReceipts(
  input: LegacyCaseInput,
): LegacyReceiptPlan {
  if (input.receiptCount > 0) return { skip: 'HAS_RECEIPT' };
  if (input.paid <= 0) return { skip: 'NOTHING_PAID' };
  const { issuedDate, completedDate } = input;
  if (!issuedDate || issuedDate >= LEGACY_RECEIPT_CUTOFF) {
    return { skip: 'NOT_LEGACY' };
  }
  const split = input.paidCustomer + input.paidInsurer;
  if (Math.abs(split - input.paid) > TOLERANCE) {
    return { skip: 'SPLIT_MISMATCH' };
  }
  if (input.paid - input.totalWithTax > TOLERANCE) {
    return { skip: 'OVER_TOTAL' };
  }

  const parts = [
    ['KH', input.paidCustomer, input.customerName],
    ['BH', input.paidInsurer, input.insurerName],
  ] as const;
  const rows = parts
    .filter(([, amount]) => amount > 0)
    .map(
      ([payerType, amount, partnerName]): LegacyReceiptRow => ({
        caseId: input.caseId,
        settlementType: 'RECEIPT',
        sourceChannel: 'OFF_SYSTEM_MANUAL',
        paymentMethod: 'OTHER',
        payerType,
        category: LEGACY_RECEIPT_CATEGORY,
        amount,
        transDate: completedDate ?? issuedDate,
        partnerName: partnerName?.trim() || null,
        note: LEGACY_RECEIPT_NOTE,
      }),
    );
  return { skip: null, rows, dateFromIssue: !completedDate };
}
