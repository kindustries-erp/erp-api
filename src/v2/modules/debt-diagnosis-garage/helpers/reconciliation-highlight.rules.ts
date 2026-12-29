import { normalizeVietnamese } from '@/v2/core/platform/base/helpers/text-normalize.util';
import {
  compact,
  MIN_PLATE_LENGTH,
  PLATE_IN_TEXT,
  sameAmount,
} from './diagnosis-bank-match.rules';
import {
  baseCaseCode,
  coreName,
  LEGAL_WORDS,
} from './reconciliation-grade.rules';

/** AMOUNT: bằng số tiền phiếu thu. DUE: tiền hóa đơn bằng số phải thu nhưng khác số tiền phiếu thu. */
export type MatchKind =
  | 'PLATE'
  | 'CODE'
  | 'AMOUNT'
  | 'DUE'
  | 'INVOICE_NO'
  | 'NAME';
export type MatchSource = 'CASE' | 'RECEIPT' | 'BANK' | 'INVOICE';

/** Một đoạn chữ để hiện; có `kind` thì tô màu, `differ` là thông tin cùng loại nhưng khác phiếu. */
export interface Segment {
  text: string;
  kind?: MatchKind;
  differ?: boolean;
}

export interface MatchInput {
  case: {
    code: string;
    plate: string | null;
    customer: string | null;
    insurer: string | null;
    total: number;
    customerDue: number;
    insurerDue: number;
  };
  /** `text` chỉ truyền khi trang có hiện ghi chú phiếu thu. */
  receipt?: { amount: number; text: string | null };
  bank?: { amount: number; sender: string | null; description: string | null };
  invoices: {
    no: string | null;
    amount: number;
    plate: string | null;
    buyer: string | null;
    description: string | null;
  }[];
}

export interface MatchResult {
  same: { kind: MatchKind; sources: MatchSource[] }[];
  differ: { kind: MatchKind; sources: MatchSource[] }[];
  missing: MatchKind[];
  /** Tách một ô chữ thành các đoạn đã đánh dấu, số tài khoản dài đã che. */
  segments: (value: string | null | undefined) => Segment[];
  amountKind: (source: MatchSource, amount: number) => MatchKind | undefined;
  invoiceNoMatched: (no: string | null) => boolean;
}

interface Hit {
  from: number;
  to: number;
  kind: MatchKind;
  differ?: boolean;
}

const MIN_NAME = 3;
const MIN_LOOSE_NAME = 8;
const CASE_CODE_IN_TEXT = /gr ?pdv ?\d{4} ?\d{4}/g;
/** Dãy số từ 8 chữ số trở lên coi là số tài khoản, số thẻ. */
const LONG_DIGITS = /\d{8,}/g;
const AMOUNT_IN_TEXT =
  /(?<![\d.,])(?:\d{1,3}(?:[.,]\d{3})+|\d{5,10})(?![.,]?\d)/g;

const tidy = (value: string | null | undefined) =>
  (value ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();

/** Chữ đã bỏ dấu kèm vị trí gốc của từng ký tự, để tìm trên bản bỏ dấu mà tô trên bản gốc. */
function indexed(raw: string) {
  let text = '';
  const at: number[] = [];
  for (let i = 0; i < raw.length; i++) {
    const c = normalizeVietnamese(raw[i]);
    if (c) {
      for (const x of c) {
        text += x;
        at.push(i);
      }
    } else if (text && !text.endsWith(' ')) {
      text += ' ';
      at.push(i);
    }
  }
  return { text, at };
}

/** Mẫu tìm bỏ qua dấu cách: "51d93269" khớp "51d 932 69". */
const spaced = (needle: string) => new RegExp([...needle].join(' ?'), 'g');

/** Tên ngắn phải đứng thành từ riêng; tên dài khớp cả khi ngân hàng bỏ dấu cách. */
function namePattern(name: string): RegExp {
  const gap = `(?: (?:${LEGAL_WORDS})(?= ))* ?`;
  const body = name.split(' ').join(gap);
  return new RegExp(
    name.length >= MIN_LOOSE_NAME ? body : `(?<![a-z0-9])${body}(?![a-z0-9])`,
    'g',
  );
}

const invoiceDigits = (no: string | null) =>
  (no ?? '').replace(/\D/g, '').replace(/^0+/, '');

/** Che phần nằm ngoài chỗ tô của các dãy số dài; dãy không dính chỗ tô thì giữ 4 số cuối. */
function maskedPart(raw: string, from: number, to: number): string {
  let out = '';
  let pos = from;
  for (const m of raw.matchAll(LONG_DIGITS)) {
    const start = Math.max(m.index, from);
    const end = Math.min(m.index + m[0].length, to);
    if (start >= end) continue;
    const whole = start === m.index && end === m.index + m[0].length;
    out += `${raw.slice(pos, start)}…${whole ? m[0].slice(-4) : ''}`;
    pos = end;
  }
  return out + raw.slice(pos, to);
}

/**
 * So thông tin giữa phiếu dịch vụ, phiếu thu, sao kê và hóa đơn để tô màu trên trang đối soát.
 * Chỉ để người đọc dễ nhìn: không chấm Đúng, Sai (`reconciliation-grade.rules.ts`).
 */
export function matchDocuments(input: MatchInput): MatchResult {
  const { case: c, receipt, bank, invoices } = input;
  const plate = compact(c.plate);
  const hasPlate = plate.length >= MIN_PLATE_LENGTH;
  const code = compact(baseCaseCode(c.code));
  const customer = coreName(c.customer);
  const names = [
    ...new Set([
      customer,
      coreName(c.insurer),
      ...invoices.map((i) => coreName(i.buyer)),
    ]),
  ].filter((n) => n.length >= MIN_NAME);
  const texts: Partial<Record<MatchSource, string[]>> = {
    RECEIPT: receipt ? [tidy(receipt.text)] : [],
    BANK: bank ? [tidy(bank.sender), tidy(bank.description)] : [],
    INVOICE: invoices.flatMap((i) => [
      tidy(i.plate),
      tidy(i.buyer),
      tidy(i.description),
    ]),
  };
  const sources = (['RECEIPT', 'BANK', 'INVOICE'] as const).filter((s) =>
    texts[s]!.some(Boolean),
  );
  const found = (s: MatchSource, test: (t: string) => boolean) =>
    texts[s]!.some((t) => test(indexed(t).text));
  const where = (test: (t: string) => boolean) =>
    sources.filter((s) => found(s, test));

  const plateAt = hasPlate ? where((t) => compact(t).includes(plate)) : [];
  const otherPlate = (t: string) =>
    [...t.matchAll(PLATE_IN_TEXT)].some((m) => compact(m[1]) !== plate);
  const plateDiffer = hasPlate
    ? where(otherPlate).filter((s) => !plateAt.includes(s))
    : [];
  const codeAt = code ? where((t) => compact(t).includes(code)) : [];
  const otherCode = (t: string) =>
    [...t.matchAll(CASE_CODE_IN_TEXT)].some((m) => compact(m[0]) !== code);
  const codeDiffer = where(otherCode).filter((s) => !codeAt.includes(s));

  // Thẻ chỉ hiện tên khách, nên tên bảo hiểm và người mua phải có ở hai chứng từ mới tính là trùng
  const nameHits = names
    .map((name) => {
      const own = name === customer;
      const at = where((t) => namePattern(name).test(t));
      return { name, own, at };
    })
    .filter((n) => n.at.length + (n.own ? 1 : 0) >= 2);

  const paid = receipt?.amount ?? 0;
  const dues = [c.total, c.customerDue, c.insurerDue].filter((n) => n > 0);
  const billed = invoices.reduce((t, i) => t + i.amount, 0);
  const isPaid = (n: number) => paid > 0 && sameAmount(n, paid);
  const invoicePaid = (n: number) => isPaid(n) || isPaid(billed);
  const amountAt = [
    ...(dues.some(isPaid) ? (['CASE'] as const) : []),
    ...(bank && isPaid(bank.amount) ? (['BANK'] as const) : []),
    ...(invoices.some((i) => invoicePaid(i.amount))
      ? (['INVOICE'] as const)
      : []),
  ];
  const dueMatched = invoices
    .map((i) => i.amount)
    .filter((n) => !invoicePaid(n) && dues.some((d) => sameAmount(d, n)));

  const amountKind = (source: MatchSource, n: number) => {
    if (amountAt.length) {
      if (source === 'RECEIPT' && isPaid(n)) return 'AMOUNT';
      if (source === 'INVOICE' && invoicePaid(n)) return 'AMOUNT';
      if (source !== 'INVOICE' && isPaid(n)) return 'AMOUNT';
    }
    return (source === 'CASE' || source === 'INVOICE') &&
      dueMatched.some((d) => sameAmount(d, n))
      ? 'DUE'
      : undefined;
  };

  // Số hóa đơn ngắn dễ trùng số khác: cần chữ "hd" đứng trước hoặc đúng luôn số tiền
  const bankText = texts.BANK!.map((t) => indexed(t).text).join(' ');
  const numbers = invoices
    .map((i) => ({ no: invoiceDigits(i.no), amount: i.amount }))
    .filter(({ no }) => no.length >= 3)
    .filter(({ no, amount }) =>
      isPaid(amount)
        ? new RegExp(`(?<![a-z0-9])0*${no}(?![a-z0-9])`).test(bankText)
        : new RegExp(
            `(?<![a-z0-9])(?:hds?|hoa don)(?: so)? ?0*${no}(?![a-z0-9])`,
          ).test(bankText),
    )
    .map(({ no }) => no);

  const hitsOf = (raw: string): Hit[] => {
    const { text, at } = indexed(raw);
    const hits: Hit[] = [];
    const add = (
      pattern: RegExp,
      kind: MatchKind,
      pick: (m: RegExpMatchArray) => string = (m) => m[0],
      differ?: boolean,
    ) => {
      for (const m of text.matchAll(pattern)) {
        const part = pick(m);
        const start = m.index! + m[0].lastIndexOf(part);
        const hit = {
          from: at[start],
          to: at[start + part.length - 1] + 1,
          kind,
          ...(differ ? { differ } : {}),
        };
        if (!hits.some((h) => h.from < hit.to && hit.from < h.to)) {
          hits.push(hit);
        }
      }
    };
    if (codeAt.length) add(spaced(code), 'CODE');
    if (codeDiffer.length && !compact(text).includes(code)) {
      add(CASE_CODE_IN_TEXT, 'CODE', undefined, true);
    }
    if (plateAt.length) add(spaced(plate), 'PLATE');
    if (plateDiffer.length && !compact(text).includes(plate)) {
      add(PLATE_IN_TEXT, 'PLATE', (m) => m[1], true);
    }
    for (const { name } of nameHits) add(namePattern(name), 'NAME');
    for (const no of numbers) {
      add(new RegExp(`(?<![a-z0-9])0*${no}(?![a-z0-9])`, 'g'), 'INVOICE_NO');
    }
    for (const m of raw.matchAll(AMOUNT_IN_TEXT)) {
      const hit = { from: m.index, to: m.index + m[0].length };
      if (
        isPaid(Number(m[0].replace(/[.,]/g, ''))) &&
        !hits.some((h) => h.from < hit.to && hit.from < h.to)
      ) {
        hits.push({ ...hit, kind: 'AMOUNT' });
      }
    }
    return hits.sort((a, b) => a.from - b.from);
  };

  const segments = (value: string | null | undefined): Segment[] => {
    const raw = tidy(value);
    const out: Segment[] = [];
    let pos = 0;
    for (const { from, to, ...mark } of hitsOf(raw)) {
      if (from > pos) out.push({ text: maskedPart(raw, pos, from) });
      out.push({ text: raw.slice(from, to), ...mark });
      pos = to;
    }
    if (pos < raw.length) {
      out.push({ text: maskedPart(raw, pos, raw.length) });
    }
    return out;
  };

  const same: MatchResult['same'] = [];
  const push = (kind: MatchKind, at: MatchSource[]) =>
    at.length && same.push({ kind, sources: at });
  push('PLATE', plateAt);
  push('CODE', codeAt);
  push('AMOUNT', amountAt);
  push('DUE', dueMatched.length ? ['INVOICE'] : []);
  push('INVOICE_NO', numbers.length ? ['BANK'] : []);
  push('NAME', [...new Set(nameHits.flatMap((n) => n.at))]);
  const differ: MatchResult['differ'] = [
    { kind: 'PLATE' as const, sources: plateDiffer },
    { kind: 'CODE' as const, sources: codeDiffer },
  ].filter((d) => d.sources.length);
  const seen = new Set([...same, ...differ].map((x) => x.kind));
  const missing = (['PLATE', 'CODE', 'AMOUNT', 'NAME'] as const).filter(
    (k) =>
      !seen.has(k) &&
      !(k === 'PLATE' && !hasPlate) &&
      !(k === 'AMOUNT' && (!receipt || seen.has('DUE'))),
  );
  return {
    same,
    differ,
    missing,
    segments,
    amountKind,
    invoiceNoMatched: (no) => numbers.includes(invoiceDigits(no)),
  };
}
