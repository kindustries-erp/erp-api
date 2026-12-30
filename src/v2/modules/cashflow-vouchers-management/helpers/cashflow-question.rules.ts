import { normalizeSearchKeyword } from '@/common/utils/query-builder.util';

export interface CashflowQuestionDate {
  day: number;
  month: number;
  /** `null` khi người hỏi không ghi năm: khớp ngày tháng đó ở mọi năm. */
  year: number | null;
}

/** Những gì hiểu được từ câu hỏi. Các nhóm phải khớp đồng thời; trong một nhóm chỉ cần khớp một. */
export interface CashflowQuestionTerms {
  dates: CashflowQuestionDate[];
  /** Số có dấu phân cách hàng nghìn, có đơn vị hoặc ký hiệu tiền: chỉ là số tiền. */
  amounts: number[];
  /** Dãy số trần: có thể là số tiền, số hóa đơn hoặc số tham chiếu. */
  numbers: string[];
  /** Số đứng ngay sau chữ "hóa đơn". */
  invoiceNos: string[];
  /** Mã giao dịch, mã tham chiếu, số hóa đơn kèm ký hiệu, biển số. */
  codes: string[];
  /** Tên đối tác hoặc nội dung chuyển khoản. */
  texts: string[];
}

const MIN_DIGITS = 3;
const MIN_CODE = 4;
/** Chặn phần đã nhận dạng để hai đoạn chữ hai bên không dính thành một tên. */
const CUT = ' | ';

const UNITS: Record<string, number> = {
  k: 1e3,
  nghin: 1e3,
  ngan: 1e3,
  tr: 1e6,
  trieu: 1e6,
  ty: 1e9,
};

const EDGE = '(?![\\p{L}\\d])';
const START = '(?<![\\p{L}\\d.,/-])';
const DATE_VN = new RegExp(
  `${START}(\\d{1,2})[/-](\\d{1,2})(?:[/-](\\d{4}|\\d{2}))?(?![\\p{L}\\d/-])`,
  'gu',
);
const DATE_ISO = new RegExp(`${START}(\\d{4})-(\\d{2})-(\\d{2})${EDGE}`, 'gu');
const INVOICE_NO = new RegExp(
  `(?<!\\p{L})(?:h[oó]a đơn|ho[aá] đơn|hoa don|hđ|hd)\\s*(?:số|so)?\\s*(\\d+)(?![.,]?\\d)${EDGE}(?!\\s*(?:tri[eệ]u|tr|t[yỷ]|ngh[iì]n|ng[aà]n|k|đ|vnđ|vnd|đồng)${EDGE})`,
  'giu',
);
const WITH_UNIT = new RegExp(
  `${START}(\\d[\\d.]*(?:,\\d+)?)\\s*(tri[eệ]u|tr|t[yỷ]|ngh[iì]n|ng[aà]n|k)${EDGE}`,
  'giu',
);
const PLAIN_NUMBER = new RegExp(
  `(?<![\\p{L}\\d.,/_-])[+−-]?(\\d[\\d.,]*\\d)(\\s*(?:đ|vnđ|vnd|đồng))?(?![\\p{L}\\d_-])`,
  'giu',
);
const CODE = /[A-Za-z0-9][A-Za-z0-9._/-]*[A-Za-z0-9]/g;
const QUOTED = /["“”]([^"“”]+)["“”]/g;

/** Cụm từ của câu hỏi, không phải nội dung cần tìm. */
const PHRASES =
  /(?<!\p{L})(hóa đơn|hoá đơn|hoa don|dòng tiền|dong tien|giao dịch|giao dich|sao kê|sao ke|sổ quỹ|so quy|cấn trừ|can tru|số tiền|so tien|đối tác|doi tac|phiếu thu|phieu thu|phiếu chi|phieu chi|chuyển khoản|chuyen khoan|bao nhiêu|bao nhieu|mã gd|ma gd|như thế nào|thế nào|the nao|vì sao|tại sao|cho tôi|cho em|cho anh)(?!\p{L})/giu;

/** Từ hỏi chỉ bỏ ở hai đầu mỗi đoạn, để không cắt mất chữ nằm giữa tên (vd. "Thu", "Hoa", "Chi"). */
const EDGE_WORDS = new Set(
  `khoản khoan dòng dong tiền tien ngày ngay đã da gắn gan chưa chua cấn can còn con thiếu thieu gì gi nào nao có co
  không khong của cua từ tu cho thu chi số so mã ma là la với voi hỏi hoi xem tìm tim kiếm kiem tra tôi toi em anh ơi
  và va nhận nhan chuyển chuyen trả tra phiếu phieu này nay đó do được duoc rồi roi hết het đủ du hay hđ hd đ vnd vnđ
  theo trong ở o khớp khop kiểm hạch toán liên kết bị thì sao đâu dau vậy vay nhỉ nhé ạ mới moi giúp giup xin bank cash invoice status about for the of is`
    .split(/\s+/)
    .filter(Boolean),
);

const isRealDate = (day: number, month: number, year: number | null) => {
  // Không ghi năm thì xét theo năm nhuận để 29/02 vẫn hợp lệ.
  const d = new Date(Date.UTC(year ?? 2024, month - 1, day));
  return d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
};

/** `1.500.000`, `1,500,000` → 1500000; bỏ phần lẻ `,00`. Trả `null` nếu không phải kiểu phân cách nghìn. */
const groupedAmount = (text: string): number | null =>
  /^\d{1,3}([.,]\d{3})+([.,]\d{1,2})?$/.test(text)
    ? Number(text.replace(/[.,]\d{1,2}$/, '').replace(/\D/g, ''))
    : null;

/** `12,5` và `12.5` là thập phân; `1.500` (đúng 3 số sau dấu chấm) là một nghìn rưỡi. */
const unitAmount = (text: string, unit: string): number => {
  const [whole, fraction] = text.split(',');
  const base = /^\d{1,3}(\.\d{3})+$/.test(whole)
    ? whole.replace(/\./g, '')
    : whole;
  const value = Number(fraction ? `${base}.${fraction}` : base);
  return Math.round(value * (UNITS[normalizeSearchKeyword(unit)] ?? 1));
};

/** Bỏ từ hỏi ở hai đầu. Chữ viết hoa không đứng đầu câu được coi là tên nên giữ lại. */
function trimSegment(segment: string, isFirst: boolean): string {
  const words = segment.split(/[\s?!,;:()]+/).filter(Boolean);
  const droppable = (word: string, atStart: boolean) =>
    EDGE_WORDS.has(word.toLowerCase()) &&
    ((isFirst && atStart) || !/^\p{Lu}/u.test(word));
  let start = 0;
  let end = words.length;
  while (start < end && droppable(words[start], start === 0)) start += 1;
  while (end > start && droppable(words[end - 1], false)) end -= 1;
  return words
    .slice(start, end)
    .join(' ')
    .replace(/^\.+|\.+$/g, '');
}

const unique = <T>(list: T[]): T[] => [...new Set(list)];

/** Tách câu hỏi thành ngày, số tiền, mã và chữ. Hàm thuần, không đọc DB. */
export function parseCashflowQuestion(question: string): CashflowQuestionTerms {
  const terms: CashflowQuestionTerms = {
    dates: [],
    amounts: [],
    numbers: [],
    invoiceNos: [],
    codes: [],
    texts: [],
  };
  const addDate = (whole: string, d: string, m: string, y?: string) => {
    const [day, month] = [Number(d), Number(m)];
    const year = y ? Number(y.length === 2 ? `20${y}` : y) : null;
    if (!isRealDate(day, month, year)) return whole;
    terms.dates.push({ day, month, year });
    return CUT;
  };

  let rest = question.normalize('NFC');
  rest = rest.replace(QUOTED, (whole, text: string) => {
    // Trong ngoặc kép mà chỉ có số hoặc mã thì vẫn nhận dạng như thường.
    if (/\d/.test(text) || !text.trim()) return ` ${text} `;
    terms.texts.push(text.trim());
    return CUT;
  });
  rest = rest.replace(DATE_ISO, (w, y: string, m: string, d: string) =>
    addDate(w, d, m, y),
  );
  rest = rest.replace(DATE_VN, (w, d: string, m: string, y?: string) =>
    addDate(w, d, m, y),
  );
  rest = rest.replace(INVOICE_NO, (_w, no: string) => {
    terms.invoiceNos.push(no);
    return CUT;
  });
  rest = rest.replace(WITH_UNIT, (_w, value: string, unit: string) => {
    terms.amounts.push(unitAmount(value, unit));
    return CUT;
  });
  rest = rest.replace(PLAIN_NUMBER, (whole, text: string, money?: string) => {
    const grouped = groupedAmount(text);
    if (grouped !== null) terms.amounts.push(grouped);
    else if (!/^\d+$/.test(text) || text.length < MIN_DIGITS) return whole;
    else if (money) terms.amounts.push(Number(text));
    else terms.numbers.push(text);
    return CUT;
  });
  rest = rest.replace(CODE, (token) => {
    if (token.length < MIN_CODE || !/\d/.test(token) || !/[A-Za-z]/.test(token))
      return token;
    terms.codes.push(token);
    return CUT;
  });
  rest
    .replace(PHRASES, CUT)
    .split('|')
    .map((segment, i) => trimSegment(segment, i === 0))
    .filter((text) => normalizeSearchKeyword(text).length > 1)
    .forEach((text) => terms.texts.push(text));

  return {
    ...terms,
    amounts: unique(terms.amounts).filter(Number.isSafeInteger),
    numbers: unique(terms.numbers),
    invoiceNos: unique(terms.invoiceNos),
    codes: unique(terms.codes),
    texts: unique(terms.texts),
  };
}

export const hasQuestionTerms = (terms: CashflowQuestionTerms): boolean =>
  Object.values(terms).some((list: unknown[]) => list.length > 0);
