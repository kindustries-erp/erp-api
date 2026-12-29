import { normalizeVietnamese } from '@/v2/core/platform/base/helpers/text-normalize.util';
import type {
  BankLineSignal,
  BankLineStrength,
  BankLineView,
  DiagnosisBankLine,
  DiagnosisCase,
  DiagnosisInvoice,
  DiagnosisParty,
} from './diagnosis.types';

/** Lệch tối đa khi so tiền (VND). */
export const AMOUNT_TOLERANCE = 1;

export const MIN_PLATE_LENGTH = 7;
const MIN_NAME_LENGTH = 8;

/** Bỏ dấu, bỏ mọi ký tự không phải chữ số: "51H 323-22" -> "51h32322". */
export const compact = (value: string | null | undefined): string =>
  normalizeVietnamese(value).replace(/ /g, '');

/** Biển số trong chữ đã qua `normalizeVietnamese`, nhóm 1 là biển số. */
export const PLATE_IN_TEXT =
  /(?:^|[^a-z0-9])(\d{2} ?[a-z]{1,2}\d? ?\d{3} ?\d{2})(?![0-9])/g;

/** Tổ chức bảo hiểm hoặc tài khoản trung gian mà bảo hiểm dùng để chuyển theo lô. */
const INSURER_SENDER =
  /\b(bao hiem|bh|bhbv|pjico|pvi|mic|dbv|bao viet|bao long|bao minh)\b|tk tg chuyen tien/;

export const sameAmount = (a: number, b: number): boolean =>
  Math.abs(a - b) <= AMOUNT_TOLERANCE;

/** Bên trả theo người chuyển tiền, không theo chữ "bảo hiểm" trong nội dung. */
export function isInsurerSender(line: DiagnosisBankLine): boolean {
  return INSURER_SENDER.test(normalizeVietnamese(line.senderName));
}

function otherPlates(description: string, plate: string): boolean {
  return [...description.matchAll(PLATE_IN_TEXT)].some(
    (m) => m[1].replace(/ /g, '') !== plate,
  );
}

/** Dấu hiệu cho thấy dòng tiền thuộc phiếu dịch vụ này (chưa xét số tiền). */
export function bankLineSignals(
  line: DiagnosisBankLine,
  c: DiagnosisCase,
  invoices: DiagnosisInvoice[],
): BankLineSignal[] {
  const text = normalizeVietnamese(line.description);
  const tight = text.replace(/ /g, '');
  const plate = compact(c.plate);
  const name = compact(c.customerName);
  const signals: BankLineSignal[] = [];
  const hasPlate = plate.length >= MIN_PLATE_LENGTH && tight.includes(plate);
  if (hasPlate) signals.push('PLATE');
  const code = compact(c.code);
  if (code && tight.includes(code)) signals.push('CASE_CODE');
  const byInvoice = invoices.some((i) => {
    const no = i.invoiceNo.replace(/\D/g, '').replace(/^0+/, '');
    return (
      no.length >= 3 &&
      new RegExp(`\\b(?:hd|hoa don)(?: so)? ?0*${no}\\b`).test(text)
    );
  });
  if (byInvoice) signals.push('INVOICE_NO');
  if (
    name.length >= MIN_NAME_LENGTH &&
    (compact(line.senderName).includes(name) || tight.includes(name))
  ) {
    signals.push('NAME');
  }
  if (!hasPlate && otherPlates(text, plate)) signals.push('OTHER_PLATE');
  return signals;
}

export function strengthOf(signals: BankLineSignal[]): BankLineStrength {
  const has = (s: BankLineSignal) => signals.includes(s);
  if (has('PLATE') || has('CASE_CODE') || has('INVOICE_NO')) return 'STRONG';
  // Đúng tên nhưng ghi biển số xe khác: có thể khách gõ nhầm, cũng có thể trả cho xe khác.
  return has('NAME') && !has('OTHER_PLATE') ? 'LIKELY' : 'POSSIBLE';
}

export function toBankLineView(
  line: DiagnosisBankLine,
  signals: BankLineSignal[],
): BankLineView {
  return {
    id: line.id,
    code: line.code,
    sourceType: line.sourceType,
    bankAccountId: line.bankAccountId,
    date: line.date,
    amount: line.amount,
    available: Math.max(0, line.amount - line.usedByOthers),
    senderName: line.senderName?.replace(/\s+/g, ' ').trim() || null,
    description: line.description?.replace(/\s+/g, ' ').trim() || null,
    signals,
    strength: strengthOf(signals),
    usedByCaseCodes: line.usedByCaseCodes,
    receiptCodes: line.receiptCodes,
    confirmation: line.confirmation,
  };
}

/** Dòng tiền thuộc phần của bên nào. Phiếu chỉ có một bên nợ thì mọi dòng thuộc bên đó. */
export function partyOfLine(
  line: DiagnosisBankLine,
  parties: { party: DiagnosisParty; expected: number }[],
): DiagnosisParty | null {
  if (line.confirmation) return line.confirmation.party;
  const has = (p: DiagnosisParty) => parties.some((x) => x.party === p);
  if (isInsurerSender(line)) {
    if (has('INSURER')) return 'INSURER';
    // Bảo hiểm chuyển cho phiếu không có phần bảo hiểm: chỉ nhận khi đúng số tiền.
    const own = parties.find((x) => x.party === 'CUSTOMER');
    return own && sameAmount(line.amount, own.expected) ? 'CUSTOMER' : null;
  }
  const insurer = parties.find((x) => x.party === 'INSURER');
  if (
    insurer &&
    !line.senderName?.trim() &&
    sameAmount(line.amount, insurer.expected)
  ) {
    return 'INSURER';
  }
  return has('CUSTOMER') ? 'CUSTOMER' : 'INSURER';
}
