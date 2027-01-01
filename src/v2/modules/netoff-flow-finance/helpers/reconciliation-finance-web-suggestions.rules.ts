import { descriptionMentionsInvoice } from '@/v2/core/flows/cashflow-links';

import { needsNoInvoice } from './reconciliation-finance-web-options';
import type {
  FinanceWebInvoice,
  FinanceWebPair,
  FinanceWebReason,
  FinanceWebSource,
  FinanceWebSuggestion,
} from './reconciliation-finance-web.types';

const DAY_MS = 86_400_000;
/** Chỉ trùng số tiền thì hai chứng từ phải gần ngày nhau; có thêm dấu hiệu thì nới tới một năm. */
const NEAR_DAYS = 60;
const FAR_DAYS = 365;
const MIN_NAME = 6;
const cents = (n: number) => Math.round(n * 100);

/** Tên so sánh: bỏ dấu, loại hình công ty và chữ "Greenway" (có trên mọi chứng từ của mình). */
export const plainName = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .replace(
      /\b(CONG TY|CTY|TNHH|CO PHAN|CP|MTV|MOT THANH VIEN|TM DV|TMDV|THUONG MAI|DICH VU|GREENWAY)\b/g,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();

interface Signs {
  invoice: FinanceWebInvoice;
  source: FinanceWebSource;
  amount: number;
  reasons: FinanceWebReason[];
  gap: number;
}

/**
 * Ghép chứng từ chưa cấn đồng nào (thuần). Ứng viên phải khớp đúng số còn lại. "Chắc" khi có thêm dấu hiệu (đối tác,
 * tên, số hóa đơn), gần ngày hoặc ghi đúng số hóa đơn, và không có ứng viên nào khác cũng có dấu hiệu, ở cả hai phía. Mỗi dòng tiền và mỗi hóa đơn trả
 * ứng viên tốt nhất.
 */
export function buildFinanceSuggestions(input: {
  sources: FinanceWebSource[];
  invoices: FinanceWebInvoice[];
  pairs: FinanceWebPair[];
}): FinanceWebSuggestion[] {
  const paired = new Set(input.pairs.map((p) => p.sourceId));
  const byAmount = new Map<
    string,
    { invoice: FinanceWebInvoice; name: string }[]
  >();
  for (const invoice of input.invoices) {
    if (!invoice.usable || invoice.open <= 0) continue;
    const key = `${invoice.direction}|${cents(invoice.open)}`;
    const entry = { invoice, name: plainName(invoice.party) };
    byAmount.set(key, [...(byAmount.get(key) ?? []), entry]);
  }
  const found: Signs[] = [];
  for (const source of input.sources) {
    if (paired.has(source.id) || source.loan || needsNoInvoice(source.purpose))
      continue;
    const text = ` ${plainName(`${source.description} ${source.counterparty}`)} `;
    const key = `${source.direction}|${cents(source.amount)}`;
    for (const { invoice, name } of byAmount.get(key) ?? []) {
      const reasons: FinanceWebReason[] = ['AMOUNT'];
      if (source.partnerId && source.partnerId === invoice.partnerId) {
        reasons.push('PARTNER');
      }
      if (name.length >= MIN_NAME && text.includes(` ${name} `)) {
        reasons.push('NAME');
      }
      if (descriptionMentionsInvoice(source.description, invoice.invoiceNo)) {
        reasons.push('INVOICE_NO');
      }
      const gap =
        Math.abs(Date.parse(source.date) - Date.parse(invoice.date)) / DAY_MS;
      if (gap > (reasons.length > 1 ? FAR_DAYS : NEAR_DAYS)) continue;
      found.push({ source, invoice, amount: source.amount, reasons, gap });
    }
  }
  return pickBest(found);
}

const rank = (a: Signs, b: Signs) =>
  b.reasons.length - a.reasons.length ||
  a.gap - b.gap ||
  a.invoice.code.localeCompare(b.invoice.code) ||
  a.source.code.localeCompare(b.source.code);

function group(list: Signs[], id: (s: Signs) => string): Map<string, Signs[]> {
  const map = new Map<string, Signs[]>();
  for (const s of list) map.set(id(s), [...(map.get(id(s)) ?? []), s]);
  map.forEach((rows) => rows.sort(rank));
  return map;
}

function pickBest(found: Signs[]): FinanceWebSuggestion[] {
  const bySource = group(found, (s) => s.source.id);
  const byInvoice = group(found, (s) => s.invoice.id);
  const alone = (rows: Signs[]) =>
    rows.filter((s) => s.reasons.length > 1).length === 1;
  const best = new Set(
    [...bySource.values(), ...byInvoice.values()].map((rows) => rows[0]),
  );
  return [...best].map((s) => ({
    sourceId: s.source.id,
    invoiceId: s.invoice.id,
    amount: s.amount,
    reasons: s.reasons,
    strong:
      s.reasons.length > 1 &&
      (s.gap <= NEAR_DAYS || s.reasons.includes('INVOICE_NO')) &&
      alone(bySource.get(s.source.id)!) &&
      alone(byInvoice.get(s.invoice.id)!),
  }));
}
