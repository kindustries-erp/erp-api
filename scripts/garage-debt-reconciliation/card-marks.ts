import {
  matchDocuments,
  type MatchKind,
  type MatchResult,
  type MatchSource,
} from '../../src/v2/modules/debt-diagnosis-garage/helpers/reconciliation-highlight.rules';
import type { Card } from './cards';

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!,
  );

/** Tên từng loại và lời giải thích trong chú giải. Màu và ký hiệu ở `card.css`. */
const KINDS: Record<MatchKind, [string, string]> = {
  PLATE: ['biển số', 'Biển số trùng phiếu'],
  CODE: ['mã phiếu', 'Mã phiếu trùng'],
  AMOUNT: ['số tiền phiếu thu', 'Bằng số tiền phiếu thu'],
  DUE: ['tiền hóa đơn bằng phải thu', 'Tiền hóa đơn bằng phải thu'],
  INVOICE_NO: ['số hóa đơn', 'Số hóa đơn có trong sao kê'],
  NAME: ['tên', 'Tên trùng'],
};
const SOURCES: Record<MatchSource, string> = {
  CASE: 'phiếu dịch vụ',
  RECEIPT: 'phiếu thu',
  BANK: 'sao kê',
  INVOICE: 'hóa đơn',
};

const mark = (html: string, kind: MatchKind, differ = false) =>
  `<mark class="hl ${kind.toLowerCase()}${differ ? ' differ' : ''}" title="${differ ? `Khác ${KINDS[kind][0]} của phiếu` : KINDS[kind][1]}">${html}</mark>`;

/** Chữ của một ô, phần trùng được tô, số tài khoản dài đã che. */
export const marked = (m: MatchResult, value: string | null | undefined) =>
  m
    .segments(value)
    .map((s) => (s.kind ? mark(esc(s.text), s.kind, s.differ) : esc(s.text)))
    .join('');

export const markIf = (html: string, kind: MatchKind | undefined) =>
  kind ? mark(html, kind) : html;

export const matchStrip = ({ c }: Card, s: Card['strips'][number]) => {
  const r = s.receipt;
  return matchDocuments({
    case: {
      code: c.code,
      plate: c.plate,
      customer: c.customer,
      insurer: c.insurer,
      total: c.total,
      customerDue: c.customerDue,
      insurerDue: c.insurerDue,
    },
    receipt: r && { amount: r.amount, text: r.lineId ? null : r.note },
    bank: r?.lineId
      ? { amount: r.lineAmount, sender: r.sender, description: r.description }
      : undefined,
    invoices: s.invoices.map((i) => ({
      no: i.no,
      amount: i.amount ?? 0,
      plate: i.plate,
      buyer: i.buyer,
      description: i.description,
    })),
  });
};

/** Tô phần đầu thẻ theo mọi bộ chứng từ của phiếu: trùng ở một bộ là đủ. */
export function markCase(results: MatchResult[]) {
  const has = (kind: MatchKind) =>
    results.some((m) => m.same.some((x) => x.kind === kind));
  return {
    text: (value: string | null, kind: 'PLATE' | 'CODE') =>
      markIf(esc(value ?? ''), value && has(kind) ? kind : undefined),
    name: (value: string | null) => {
      const hit = results.find((m) => m.segments(value).some((s) => s.kind));
      return hit ? marked(hit, value) : esc(value ?? '');
    },
    amount: (html: string, n: number) => {
      const kinds = results.map((m) => m.amountKind('CASE', n));
      return markIf(
        html,
        kinds.find((k) => k === 'AMOUNT') ?? kinds.find(Boolean),
      );
    },
  };
}

/** Dòng tóm tắt dưới mỗi bộ chứng từ. Không có sao kê và hóa đơn thì không có gì để so. */
export function matchSummary(m: MatchResult, comparable: boolean): string {
  if (!comparable) return '';
  const list = (rows: MatchResult['same']) =>
    rows
      .map(({ kind, sources }) =>
        kind === 'DUE' || kind === 'INVOICE_NO'
          ? KINDS[kind][0]
          : `${KINDS[kind][0]} (${sources.map((s) => SOURCES[s]).join(', ')})`,
      )
      .join('; ');
  const parts = [
    m.same.length
      ? `<span><b class="ok">Trùng:</b> ${list(m.same)}</span>`
      : '',
    m.differ.length
      ? `<span><b class="bad">Lệch:</b> ${list(m.differ)}</span>`
      : '',
    m.missing.length
      ? `<span><b>Không thấy trùng:</b> ${m.missing.map((k) => KINDS[k][0]).join(', ')}</span>`
      : '',
  ];
  return `<p class="match">${parts.join('')}</p>`;
}

export const legend = () =>
  `<div class="legend"><button type="button" id="hl" aria-pressed="true" title="Bật hoặc tắt tô màu thông tin trùng">Tô màu</button>${(Object.keys(KINDS) as MatchKind[]).map((k) => mark(KINDS[k][1], k)).join('')}${mark('Khác với phiếu', 'PLATE', true)}</div>`;
