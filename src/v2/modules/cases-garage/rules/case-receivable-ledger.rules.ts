/**
 * Còn phải thu và Thu dư của cả phiếu theo sổ công nợ V2, tính riêng khách và bảo hiểm rồi mới cộng,
 * nên tiền dư của bên này không che số còn nợ của bên kia. Hàm thuần.
 * Bản SQL cùng quy tắc: `helpers/case-receivable-ledger.sql.ts`; sửa một bên phải sửa bên kia.
 */
import { CaseStatus } from '../entities/case-garage.enums';
import {
  type CaseCollection,
  differs,
  resolveCollection,
} from './case-money.rules';

/** Các khoản phải thu còn hiệu lực của một phiếu, đã cộng theo phiếu. */
export interface CaseReceivableLedger {
  original: number;
  settled: number;
  overCollected: number;
  customerOutstanding: number;
  insurerOutstanding: number;
  /** Phần của bảo hiểm trong `original`, `settled`, `overCollected`; còn lại là khách. */
  insurerOriginal: number;
  insurerSettled: number;
  insurerOverCollected: number;
}

export interface CaseLedgerCollection extends CaseCollection {
  /** Còn thu từng bên theo sổ; null khi sổ không dùng được, người gọi tự tính theo phần chia. */
  byPayer: { customer: number; insurer: number } | null;
}

/** Tiền của một bên theo sổ công nợ. */
export interface CasePayerMoney {
  due: number;
  paid: number;
  outstanding: number;
  overCollected: number;
}

export interface CasePayerMoneySplit {
  customer: CasePayerMoney;
  insurer: CasePayerMoney;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Sổ chỉ dùng được khi số gốc khớp tổng phiếu và số đã tất toán khớp số đã thu. */
const usable = (
  ledger: CaseReceivableLedger | undefined,
  total: number,
  receipts: number,
): ledger is CaseReceivableLedger =>
  !!ledger &&
  !differs(ledger.original, total) &&
  !differs(ledger.settled, receipts);

/** Phiếu không có khoản nợ hoặc sổ lệch thì giữ cách tính trên cả phiếu. */
export function resolveLedgerCollection(
  status: CaseStatus,
  totalWithTax: number | null,
  receipts: number,
  ledger?: CaseReceivableLedger,
): CaseLedgerCollection {
  const whole = resolveCollection(status, totalWithTax, receipts);
  if (!usable(ledger, totalWithTax ?? 0, receipts)) {
    return { ...whole, byPayer: null };
  }
  const completed = status === CaseStatus.COMPLETED;
  return {
    paid: whole.paid,
    outstanding: completed
      ? round2(ledger.customerOutstanding + ledger.insurerOutstanding)
      : null,
    overCollected: round2(ledger.overCollected),
    byPayer: completed
      ? {
          customer: ledger.customerOutstanding,
          insurer: ledger.insurerOutstanding,
        }
      : null,
  };
}

/** Phải thu, đã thu, còn thu, thu dư từng bên theo sổ, ở mọi trạng thái phiếu; null khi sổ không dùng được. */
export function resolvePayerMoney(
  totalWithTax: number | null,
  receipts: number,
  ledger?: CaseReceivableLedger,
): CasePayerMoneySplit | null {
  if (!usable(ledger, totalWithTax ?? 0, receipts)) return null;
  return {
    customer: {
      due: round2(ledger.original - ledger.insurerOriginal),
      paid: round2(ledger.settled - ledger.insurerSettled),
      outstanding: ledger.customerOutstanding,
      overCollected: round2(ledger.overCollected - ledger.insurerOverCollected),
    },
    insurer: {
      due: ledger.insurerOriginal,
      paid: ledger.insurerSettled,
      outstanding: ledger.insurerOutstanding,
      overCollected: ledger.insurerOverCollected,
    },
  };
}
