import {
  AMOUNT_TOLERANCE,
  bankLineSignals,
  sameAmount,
  toBankLineView,
} from './diagnosis-bank-match.rules';
import type {
  DiagnosisBankLine,
  DiagnosisInput,
  DiagnosisParty,
  DiagnosisReceipt,
  ReceiptView,
} from './diagnosis.types';

/** Phiếu thu và sao kê ghi lệch nhau tối đa bấy nhiêu ngày thì vẫn coi là một khoản. */
const RECEIPT_DATE_WINDOW_DAYS = 10;
/** Phương thức không đi qua sao kê ngân hàng của công ty. */
const NOT_BANK_METHODS = new Set(['Tiền mặt', 'Chuyển khoản khác', 'Khác']);

const dayGap = (a: string, b: string) =>
  Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/** Bước 2: mỗi phiếu thu "đã thu" tìm dòng sao kê làm bằng chứng; một dòng dùng được cho nhiều phiếu nếu còn đủ tiền. */
export function findEvidence(
  receipts: DiagnosisReceipt[],
  input: DiagnosisInput,
  left: Map<string, number>,
): ReceiptView[] {
  const signalsOf = (l: DiagnosisBankLine) =>
    bankLineSignals(l, input.case, input.invoices);
  const take = (
    r: DiagnosisReceipt,
    line: DiagnosisBankLine,
    evidence: 'LINKED' | 'MATCHED',
  ): ReceiptView => {
    left.set(line.id, (left.get(line.id) ?? 0) - r.amount);
    return {
      ...base(r),
      evidence,
      bankLine: toBankLineView(line, signalsOf(line)),
    };
  };
  const base = (r: DiagnosisReceipt) => ({
    id: r.id,
    code: r.code,
    date: r.date,
    amount: r.amount,
    method: r.method,
    unallocated: r.unallocated,
  });
  // Phiếu đã gắn sẵn giữ chỗ trước, phiếu chưa gắn mới dò trong phần còn lại.
  const views = new Map<string, ReceiptView>();
  for (const r of receipts) {
    const line = input.bankLines.find((l) => l.id === r.linkedLineId);
    if (line) views.set(r.id, take(r, line, 'LINKED'));
  }
  for (const r of receipts) {
    if (views.has(r.id)) continue;
    const line = input.bankLines.find(
      (l) =>
        !l.isInternal &&
        sameAmount(l.amount, r.amount) &&
        (left.get(l.id) ?? 0) + AMOUNT_TOLERANCE >= r.amount &&
        r.date !== null &&
        dayGap(l.date, r.date) <= RECEIPT_DATE_WINDOW_DAYS &&
        signalsOf(l).length > 0,
    );
    views.set(
      r.id,
      line
        ? take(r, line, 'MATCHED')
        : {
            ...base(r),
            evidence: NOT_BANK_METHODS.has(r.method ?? '')
              ? 'NOT_BANK'
              : 'NONE',
            bankLine: null,
          },
    );
  }
  return receipts.map((r) => views.get(r.id)!);
}

/** Phiếu thu của một bên ở phiếu không xuất hóa đơn: không đối chiếu sao kê. */
export const receiptsWithoutBank = (
  receipts: DiagnosisReceipt[],
  party: DiagnosisParty,
): ReceiptView[] =>
  receipts
    .filter((r) => r.party === party)
    .map((r) => ({
      id: r.id,
      code: r.code,
      date: r.date,
      amount: r.amount,
      method: r.method,
      unallocated: r.unallocated,
      evidence: 'NOT_REQUIRED',
      bankLine: null,
    }));
