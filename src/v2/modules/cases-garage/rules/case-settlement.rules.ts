/**
 * Tổng hợp cấn trừ ERP của một vụ việc và các cảnh báo TÍNH LÚC ĐỌC (phụ thuộc thu chi nên không lưu).
 * Hàm thuần. Bản SQL dùng để lọc, sắp xếp nằm ở `legacy-source/legacy-case.sql.ts`; sửa một bên phải sửa bên kia.
 */
import type { CaseStatus } from '../entities/case-garage.enums';
import {
  differs,
  MONEY_TOLERANCE,
  resolveCollection,
  toAmount,
} from './case-money.rules';
import type { CaseReceivableLedger } from './case-receivable-ledger.rules';

export enum CaseReadWarning {
  /** Một khoản thu nhập tay và một khoản cấn trừ ngân hàng cùng số tiền. */
  SUSPECT_DUPLICATE_RECEIPT = 'SUSPECT_DUPLICATE_RECEIPT',
  /** Chi dư và có phiếu chi bằng đúng tổng phải thu: nghi nhập nhầm số. */
  SUSPECT_PAYMENT_EQUALS_RECEIVABLE = 'SUSPECT_PAYMENT_EQUALS_RECEIVABLE',
}

export interface CaseSettlementRow {
  settlementType: string;
  amount: unknown;
  /** `BH` là bảo hiểm trả, còn lại là khách. */
  payerType?: string | null;
  sourceChannel?: string | null;
  bankTransactionId?: string | null;
}

export interface CaseSettlementSums {
  receipts: number;
  /** Phần `receipts` do bảo hiểm trả (`payerType = BH`); phần còn lại là khách. */
  insurerReceipts?: number;
  payments: number;
  /** Hoa hồng theo đơn đã trả mà cấn trừ PAYMENT không chứa; cổng đọc dữ liệu điền. */
  commissionPaid: number;
  /** Tiền chi thường vượt phần NCC, không tính là đã chi; cổng đọc dữ liệu điền. */
  supplierExcess: number;
  duplicateReceipt: boolean;
  paymentAmounts: number[];
  /** Sổ công nợ phải thu của phiếu; không có khoản nợ thì bỏ trống. */
  ledger?: CaseReceivableLedger;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

function hasDuplicateReceipt(receipts: readonly CaseSettlementRow[]): boolean {
  return receipts.some(
    (manual) =>
      manual.sourceChannel === 'OFF_SYSTEM_MANUAL' &&
      receipts.some(
        (bank) =>
          bank !== manual &&
          !!bank.bankTransactionId &&
          toAmount(bank.amount) === toAmount(manual.amount),
      ),
  );
}

export function summarizeSettlements(
  rows: readonly CaseSettlementRow[],
): CaseSettlementSums {
  const receipts = rows.filter((r) => r.settlementType === 'RECEIPT');
  const paymentAmounts = rows
    .filter((r) => r.settlementType === 'PAYMENT')
    .map((r) => toAmount(r.amount) ?? 0);
  const sum = (values: number[]) =>
    round2(values.reduce((total, v) => total + v, 0));
  return {
    receipts: sum(receipts.map((r) => toAmount(r.amount) ?? 0)),
    insurerReceipts: sum(
      receipts
        .filter((r) => r.payerType === 'BH')
        .map((r) => toAmount(r.amount) ?? 0),
    ),
    payments: sum(paymentAmounts),
    commissionPaid: 0,
    supplierExcess: 0,
    duplicateReceipt: hasDuplicateReceipt(receipts),
    paymentAmounts,
  };
}

export function resolveReadWarnings(
  sums: CaseSettlementSums | undefined,
  totalWithTax: number | null,
  overPaid: number | null,
): CaseReadWarning[] {
  const found: CaseReadWarning[] = [];
  if (!sums) return found;
  if (sums.duplicateReceipt) {
    found.push(CaseReadWarning.SUSPECT_DUPLICATE_RECEIPT);
  }
  if (
    (overPaid ?? 0) + sums.supplierExcess > 0 &&
    (totalWithTax ?? 0) > 0 &&
    sums.paymentAmounts.some((a) => !differs(a, totalWithTax as number))
  ) {
    found.push(CaseReadWarning.SUSPECT_PAYMENT_EQUALS_RECEIVABLE);
  }
  return found;
}

export type CasePayer = 'CUSTOMER' | 'INSURER';

export interface CasePayerCollection {
  payer: CasePayer;
  /** Phải thu của bên này; null khi phiếu chưa có chi tiết. */
  due: number | null;
  collected: number;
  remaining: number | null;
  overCollected: number | null;
}

export interface CasePayerSplit {
  payers: CasePayerCollection[];
  /**
   * Một bên thu vượt trong khi tổng không vượt: người trả trên cấn trừ có thể ghi sai. Chỉ xét khi
   * phần khách cộng phần bảo hiểm khớp tổng; không khớp thì lỗi nằm ở phần chia (`SPLIT_MISMATCH`).
   */
  checkPayer: boolean;
}

/**
 * Đã thu từng bên cộng đúng theo `payerType` đã ghi trên cấn trừ (`BH` là bảo hiểm, còn lại là khách).
 * Không đoán từ tên đối tác hay ghi chú, không tự bù giữa hai bên.
 */
export function resolvePayerSplit(input: {
  status: CaseStatus;
  totalWithTax: number | null;
  customerDue: number | null;
  insurerDue: number | null;
  settlements: readonly (CaseSettlementRow & { payerType?: string | null })[];
}): CasePayerSplit {
  const receipts = input.settlements.filter(
    (s) => s.settlementType === 'RECEIPT',
  );
  const side = (payer: CasePayer, due: number | null): CasePayerCollection => {
    const { receipts: collected } = summarizeSettlements(
      receipts.filter((r) => (r.payerType === 'BH') === (payer === 'INSURER')),
    );
    const split =
      due === null ? null : resolveCollection(input.status, due, collected);
    return {
      payer,
      due,
      collected,
      remaining: split?.outstanding ?? null,
      overCollected: split?.overCollected ?? null,
    };
  };
  const payers = [
    side('CUSTOMER', input.customerDue),
    side('INSURER', input.insurerDue),
  ];
  const total = input.totalWithTax ?? 0;
  const totalCollected = summarizeSettlements(receipts).receipts;
  const totalExceeded = totalCollected - total > MONEY_TOLERANCE;
  const splitMatches =
    input.customerDue !== null &&
    input.insurerDue !== null &&
    !differs(input.customerDue + input.insurerDue, total);
  return {
    payers,
    checkPayer:
      splitMatches &&
      !totalExceeded &&
      payers.some((p) => (p.overCollected ?? 0) > MONEY_TOLERANCE),
  };
}
