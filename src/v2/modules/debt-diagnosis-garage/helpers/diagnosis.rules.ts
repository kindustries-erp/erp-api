import {
  AMOUNT_TOLERANCE,
  bankLineSignals,
  partyOfLine,
  sameAmount,
  toBankLineView,
} from './diagnosis-bank-match.rules';
import {
  findEvidence,
  receiptsWithoutBank,
} from './diagnosis-receipt-evidence.rules';
import type {
  BankLineSignal,
  BankLineView,
  CaseDiagnosis,
  DiagnosisBankLine,
  DiagnosisDebt,
  DiagnosisInput,
  InvoiceCheckStatus,
  PartyDiagnosis,
  PartyVerdict,
  ReceiptView,
} from './diagnosis.types';

const MAX_POSSIBLE_LINES = 3;
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** Bước 1: tổng hóa đơn còn hiệu lực phải bằng tổng phiếu dịch vụ. */
export function checkInvoice(input: DiagnosisInput): CaseDiagnosis['invoice'] {
  const expected = input.case.total;
  const actual = sum(input.invoices.map((i) => i.total));
  let status: InvoiceCheckStatus;
  if (!input.invoices.length) {
    status = input.case.hasVatInvoice ? 'MISSING' : 'NOT_REQUIRED';
  } else {
    status = sameAmount(actual, expected) ? 'OK' : 'MISMATCH';
  }
  return {
    status,
    expected,
    actual,
    difference: actual - expected,
    items: input.invoices,
  };
}

interface MatchedLine {
  line: DiagnosisBankLine;
  signals: BankLineSignal[];
}

/** Số còn phải thu của một bên; âm khi thu dư (sổ nợ chặn số dư ở 0 nên phải so đã thu với phải thu). */
const dueOf = (debt: DiagnosisDebt): number =>
  debt.outstanding > AMOUNT_TOLERANCE
    ? debt.outstanding
    : Math.min(0, debt.expected - debt.paid);

/** Phiếu thu "đã thu" của phiếu có hóa đơn phải gắn một dòng sao kê; khớp mà chưa gắn vẫn là thiếu. */
const isUnlinked = (r: ReceiptView) =>
  r.evidence === 'NONE' || r.evidence === 'MATCHED';

function verdictOf(
  debt: DiagnosisDebt,
  receipts: ReceiptView[],
  found: number,
): PartyVerdict {
  const unlinked = receipts.some(isUnlinked);
  const due = dueOf(debt);
  if (due < -AMOUNT_TOLERANCE) return 'OVERPAID';
  if (due <= AMOUNT_TOLERANCE) return unlinked ? 'PAID_NO_EVIDENCE' : 'PAID';
  if (found > AMOUNT_TOLERANCE) {
    if (sameAmount(found, due)) return 'MONEY_FOUND_EXACT';
    return found < due ? 'MONEY_FOUND_LESS' : 'MONEY_FOUND_MORE';
  }
  if (debt.paid <= AMOUNT_TOLERANCE) return 'UNPAID';
  return unlinked ? 'UNDERPAID_NO_EVIDENCE' : 'UNDERPAID';
}

/** Bước 3: dòng tiền vào chưa thành phiếu thu, kể cả khi khách chuyển thiếu hoặc dư so với số nợ. */
function findCandidates(
  debt: DiagnosisDebt,
  lines: MatchedLine[],
  left: Map<string, number>,
): BankLineView[] {
  const open = lines.filter(
    ({ line }) =>
      line.confirmation || (left.get(line.id) ?? 0) > AMOUNT_TOLERANCE,
  );
  const views = open.map(({ line, signals }) => {
    const exact =
      sameAmount(line.amount, debt.outstanding) ||
      sameAmount(line.amount, debt.expected);
    const view = toBankLineView(line, exact ? [...signals, 'AMOUNT'] : signals);
    return { ...view, available: Math.max(0, left.get(line.id) ?? 0) };
  });
  const sure = views.filter((v) => v.strength !== 'POSSIBLE' || v.confirmation);
  const possible = views
    .filter((v) => v.strength === 'POSSIBLE' && !v.confirmation)
    // Chỉ trùng số tiền là dấu hiệu yếu nhất, xếp sau dòng đúng tên.
    .sort(
      (a, b) =>
        Number(b.signals.includes('NAME')) - Number(a.signals.includes('NAME')),
    )
    .slice(0, MAX_POSSIBLE_LINES);
  return [...sure, ...possible];
}

function diagnoseParty(
  debt: DiagnosisDebt,
  receipts: ReceiptView[],
  candidates: BankLineView[],
): PartyDiagnosis {
  const found = sum(
    candidates
      .filter((c) => c.confirmation || c.strength !== 'POSSIBLE')
      .map((c) => c.available),
  );
  return {
    ...debt,
    verdict: verdictOf(debt, receipts, found),
    foundAmount: found,
    difference: dueOf(debt) - found,
    receipts,
    candidates,
  };
}

/**
 * Chẩn đoán một phiếu dịch vụ: hóa đơn, rồi phiếu thu, rồi sao kê. Hóa đơn sai hoặc thiếu thì dừng.
 * Phiếu không xuất hóa đơn chỉ xét phiếu thu, không dò sao kê. Hàm thuần, không đọc DB.
 */
export function diagnoseCase(input: DiagnosisInput): CaseDiagnosis {
  const invoice = checkInvoice(input);
  const c = input.case;
  const result: Omit<CaseDiagnosis, 'parties'> = {
    caseId: c.id,
    caseCode: c.code,
    licensePlate: c.plate,
    customerName: c.customerName,
    insurerName: c.insurerName,
    completedDate: c.completedDate,
    total: c.total,
    outstanding: sum(input.debts.map((d) => d.outstanding)),
    invoice,
    ledgerDifference: sum(input.debts.map((d) => d.expected)) - c.total,
  };
  if (invoice.status === 'MISMATCH' || invoice.status === 'MISSING') {
    return {
      ...result,
      parties: input.debts.map((debt) => ({
        ...debt,
        verdict: 'NOT_CHECKED' as const,
        foundAmount: 0,
        difference: debt.outstanding,
        receipts: [],
        candidates: [],
      })),
    };
  }
  if (invoice.status === 'NOT_REQUIRED') {
    return {
      ...result,
      parties: input.debts.map((debt) =>
        diagnoseParty(
          debt,
          receiptsWithoutBank(input.receipts, debt.party),
          [],
        ),
      ),
    };
  }

  const left = new Map(
    input.bankLines.map((l) => [l.id, l.amount - l.usedByOthers]),
  );
  const evidence = findEvidence(input.receipts, input, left);
  const partyById = new Map(input.receipts.map((r) => [r.id, r.party]));
  const matched: MatchedLine[] = input.bankLines
    .filter((l) => !l.isInternal)
    .map((line) => ({
      line,
      signals: bankLineSignals(line, c, input.invoices),
    }));
  return {
    ...result,
    parties: input.debts.map((debt) => {
      const own = matched.filter(({ line, signals }) => {
        if (partyOfLine(line, input.debts) !== debt.party) return false;
        if (line.confirmation || signals.some((s) => s !== 'OTHER_PLATE')) {
          return true;
        }
        return (
          debt.outstanding > AMOUNT_TOLERANCE &&
          !signals.includes('OTHER_PLATE') &&
          (sameAmount(line.amount, debt.outstanding) ||
            sameAmount(line.amount, debt.expected))
        );
      });
      return diagnoseParty(
        debt,
        evidence.filter((r) => partyById.get(r.id) === debt.party),
        // Đã hết nợ thì không gợi ý thêm tiền, trừ dòng người dùng đã xác nhận.
        findCandidates(
          debt,
          debt.outstanding > AMOUNT_TOLERANCE
            ? own
            : own.filter(({ line }) => line.confirmation),
          left,
        ),
      );
    }),
  };
}
