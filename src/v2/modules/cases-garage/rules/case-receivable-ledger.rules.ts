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
}

export interface CaseLedgerCollection extends CaseCollection {
  /** Còn thu từng bên theo sổ; null khi sổ không dùng được, người gọi tự tính theo phần chia. */
  byPayer: { customer: number; insurer: number } | null;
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
