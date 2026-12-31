import { readFileSync } from 'fs';
import { join } from 'path';
import type { Gap, PageRow, Report } from './build';
import { toCard, type Card, type Note, type Verdicts } from './cards';
import {
  legend,
  marked,
  markCase,
  markIf,
  matchStrip,
  matchSummary,
} from './card-marks';
import { cellText } from './page';
import { mask } from './match';

type Row = Record<string, any>;

const esc = (s: string | number | null | undefined) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!,
  );
const num = (n: number | null) => Math.round(n ?? 0).toLocaleString('vi-VN');
const day = (s: string | null) =>
  (s ?? '').replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3/$2/$1');
const kv = (k: string, v: string, cls = '') =>
  `<div class="kv ${cls}"><dt>${k}</dt><dd>${v}</dd></div>`;
const text = (html: string) => (html ? `<p class="txt">${html}</p>` : '');
const gap = (g: Gap) =>
  [
    g.short ? `<b class="bad">Thiếu ${num(g.short)}</b>` : '',
    g.over ? `<b class="over">Dư ${num(g.over)}</b>` : '',
  ]
    .filter(Boolean)
    .join(' ');

/** Hóa đơn đã cấn vào khoản nợ: số đã cấn và số còn thiếu. Chưa cấn không có nghĩa là chưa có hóa đơn. */
const billed = (d: PageRow['debtInvoice']) => {
  if (!d) return '';
  if (d === 'STOCK') return 'Theo dõi ở đơn mua';
  if (d === 'COMMISSION') return 'Không cấn';
  if (!d.paid) return 'chưa cấn';
  return `${num(d.paid)} ${gap(d) || '<b class="ok">Đủ</b>'}`;
};

/** Nhóm để lọc. TODO: có điểm cần xem; NONE: khách không yêu cầu hóa đơn, không có nghĩa là không phải xuất. */
const GROUPS: [string, string][] = [
  ['TODO', 'Cần xem'],
  ['LINK', 'Hóa đơn, sao kê'],
  ['NEED', 'Thiếu hóa đơn'],
  ['DUE', 'Phải thu lệch'],
  ['PAY', 'Phải trả lệch'],
  ['NONE', 'Không yêu cầu hóa đơn'],
  ['CLEAN', 'Không vướng'],
];
/** Trạng thái phiếu theo lựa chọn của người đối soát; cách suy ra ở `statusOf` trong `card.js`. */
const STATUSES = [
  ['OPEN', 'Chưa chốt'],
  ['DOING', 'Đang xử lý'],
  ['DONE', 'Đã chốt'],
];
/** Mã phải khớp `VERDICTS` ở `erp-web/vite/review-store.plugin.ts`. */
const CHOICES = [
  ['OK', 'Đúng'],
  ['WRONG', 'Sai'],
  ['ASK', 'Hỏi lại'],
];

function strip(
  card: Card,
  s: Card['strips'][number],
  m: ReturnType<typeof matchStrip>,
): string {
  const { receipt: r } = s;
  const v2 = (on: unknown) => kv('Ở V2', on ? 'Đã gắn' : 'Chưa gắn');
  const thu = r
    ? `<dl>${kv('Mã', esc(r.code))}${kv('Ngày', day(r.date))}${kv('Bên trả', r.payerType === 'BH' ? 'Bảo hiểm' : 'Khách hàng')}${kv('Số tiền', markIf(num(r.amount), m.amountKind('RECEIPT', r.amount)), 'm')}</dl>${r.lineId ? '' : text(marked(m, r.note))}`
    : '<p class="empty">Chưa có phiếu thu</p>';
  const free = r?.lineId ? r.lineAmount - r.usedAmount : 0;
  const bank = r?.lineId
    ? `<dl>${kv('Dòng', esc(r.lineCode))}${kv('Ngày', day(r.lineDate))}${kv('Người chuyển', marked(m, r.sender) || '(không ghi)')}${kv('Số tiền', markIf(num(r.lineAmount), m.amountKind('BANK', r.lineAmount)), 'm')}${r.usedAmount - r.amount > 1 ? kv('Phiếu khác dùng', num(r.usedAmount - r.amount)) : ''}${free > 1 ? kv('Chưa dùng', num(free), 'w') : ''}${v2(r.bankV2)}</dl>${text(marked(m, r.description))}`
    : `<p class="empty">${r ? 'Phiếu thu chưa gắn sao kê' : 'Chưa có'}</p>`;
  const paid = r ? r.amount : 0;
  const bill = s.invoices.length
    ? s.invoices
        .map(
          (i) =>
            `<dl>${kv('Số', `${markIf(esc(i.no), m.invoiceNoMatched(i.no) ? 'INVOICE_NO' : undefined)}<small>${esc(i.serial)}</small>`)}${kv('Ngày', day(i.date))}${kv('Người mua', marked(m, i.buyer) || '(không ghi)')}${kv('Biển số', marked(m, i.plate) || '(không ghi)')}${kv('Số tiền', markIf(num(i.amount), m.amountKind('INVOICE', i.amount ?? 0)), 'm')}${s.invoices.length === 1 && i.amount - paid > 1 ? kv('Còn phải thu', num(i.amount - paid), 'w') : ''}${v2(i.v2)}</dl>${text(marked(m, i.description))}`,
        )
        .join('')
    : `<p class="empty">${card.invoices.length ? 'Chưa ghép được hóa đơn' : card.c.vat ? 'Phiếu có tính VAT, chưa xuất hóa đơn' : 'Không xuất, phiếu không tính VAT'}</p>`;
  return `<div class="cols"><section><h4>Phiếu thu</h4>${thu}</section><section><h4>Sao kê</h4>${bank}</section><section><h4>Hóa đơn</h4>${bill}</section></div>${matchSummary(m, !!r?.lineId || !!s.invoices.length)}`;
}

function cardHtml(card: Card, at: number): string {
  const { c, debt, debts, payments } = card;
  // Phiếu không xuất hóa đơn thì chi phí cũng không có hóa đơn đầu vào: không báo "chưa cấn"
  const noBill = card.row.invoiceStatus === 'NONE';
  const matches = card.strips.map((s) => matchStrip(card, s));
  const own = markCase(matches);
  const side = (
    name: string,
    a: string,
    b: string,
    g: Gap & { due: number; paid: number },
    bill: PageRow['debtInvoice'],
  ) =>
    g.due || g.paid
      ? `<div><h4>${name}</h4><span>${a} ${own.amount(num(g.due), g.due)}</span><span>${b} ${num(g.paid)}</span>${gap(g) || '<b class="ok">Đủ</b>'}<span>Hóa đơn đã cấn: ${noBill ? 'Không xuất' : billed(bill)}</span></div>`
      : '';
  const notes = (list: Note[]) =>
    list.length
      ? `<ul class="notes">${list.map((n) => `<li><b>${esc(n.title)}.</b> ${esc(n.text)}</li>`).join('')}</ul>`
      : '';
  const head = (
    cls: string,
    name: string,
    a: string,
    due: number,
    b: string,
    paid: number,
    g: Gap,
    extra = '',
  ) =>
    `<div class="part ${cls}"><h4>${name}</h4><span>${a} <b>${num(due)}</b></span><span>${b} <b>${num(paid)}</b></span>${gap(g) || (due && !extra ? '<b class="ok">Đủ</b>' : '')}${extra}</div>`;
  const pay = debts.filter((r) => r.direction === 'PAYABLE');
  const [k, i] = [debt.customer, debt.insurer];
  const spent = payments.reduce((t, v) => t + v.amount, 0);
  // Tiền chi tính theo phiếu chi, nên gồm cả phần chưa trừ vào khoản phải trả nào
  const loose = debt.loose
    ? `<b class="over">Chưa trừ khoản nào ${num(debt.loose)}</b>`
    : '';
  const owed = pay.length
    ? `<div class="tbl"><table><thead><tr><th>Khoản phải trả</th><th>Tên</th><th class="n">Phải trả</th><th class="n">Đã trừ</th><th class="n">Thiếu, dư</th><th>Phiếu chi đã trừ</th><th class="n">Hóa đơn đã cấn</th></tr></thead><tbody>${pay.map((r) => `<tr><td>${esc(cellText(r.cells[4]))}</td><td class="l">${esc(cellText(r.cells[5]))}</td><td class="n">${num(r.cells[6] as number)}</td><td class="n">${num(r.cells[7] as number)}</td><td class="n">${gap(r.cells[8] as Gap) || '<b class="ok">Đủ</b>'}</td><td class="pre">${esc(cellText(r.cells[9]))}</td><td class="n">${noBill ? 'Không có đầu vào' : billed(r.debtInvoice)}</td></tr>`).join('')}</tbody></table></div>`
    : '<p class="empty pad">Phiếu không ghi khoản phải trả nào</p>';
  const paid = payments.length
    ? `<div class="tbl"><table><thead><tr><th>Phiếu chi</th><th>Ngày</th><th>Nội dung</th><th class="n">Tiền chi</th><th class="n">Chưa trừ khoản nào</th><th>Sao kê</th></tr></thead><tbody>${payments.map((v) => `<tr><td>${esc(v.code)}</td><td>${day(v.date)}</td><td class="l">${esc(mask([v.content, v.partner, v.note].filter(Boolean).join(', ')))}</td><td class="n">${num(v.amount)}</td><td class="n">${v.looseAmount ? `<b class="over">${num(v.looseAmount)}</b>` : ''}</td><td>${esc(v.lineCode ?? 'Chưa gắn')}</td></tr>`).join('')}</tbody></table></div>`
    : '<p class="empty pad">Chưa có phiếu chi</p>';
  return `<article id="${esc(c.code)}" data-key="case:${c.id}" data-g="${card.groups.join(' ')}"><header><h3><span>${at}</span>${own.text(c.code, 'CODE')}</h3><b class="st" data-is="OPEN">Chưa chốt</b><p>${[own.text(c.plate, 'PLATE'), own.name(c.customer)].filter(Boolean).join(', ')}</p><strong>${own.amount(num(c.total), c.total)}</strong></header>
${head('in', 'Thu', 'Phải thu', k.due + i.due, 'Đã thu', k.paid + i.paid, { short: k.short + i.short, over: k.over + i.over })}${notes(card.list.filter((n) => n.kind !== 'PAY'))}${k.due || k.paid || i.due || i.paid ? `<div class="sides">${side('Khách hàng', 'Phải thu', 'Đã thu', k, debt.customerInvoice)}${side('Bảo hiểm', 'Phải thu', 'Đã thu', i, debt.insurerInvoice)}</div>` : ''}${card.strips.map((s, n) => strip(card, s, matches[n])).join('')}
${head('out', 'Chi', 'Phải trả', debt.payable.due, 'Đã chi', spent, debt.payable, loose)}${notes(card.list.filter((n) => n.kind === 'PAY'))}${pay.length || payments.length ? `${noBill ? '<p class="txt pad">Phiếu không xuất hóa đơn, nên chi phí không có hóa đơn đầu vào.</p>' : ''}${owed}${paid}` : '<p class="empty pad">Phiếu không có khoản chi nào</p>'}
<footer><div class="pick" role="group" aria-label="Anh chốt ${esc(c.code)}">${CHOICES.map(([v, t]) => `<button type="button" data-pick="${v}" aria-pressed="false">${t}</button>`).join('')}</div><input type="text" class="note" maxlength="2000" placeholder="Ghi chú" aria-label="Ghi chú ${esc(c.code)}"><span class="seen" hidden>Đã xem</span></footer></article>`;
}

export function renderCardPage(
  report: Report,
  meta: {
    month: string;
    db: string;
    at: string;
    statementTo: string;
    notes: Verdicts;
  },
): string {
  const [y, m] = meta.month.split('-');
  const title = `Đối soát garage tháng ${Number(m)}/${y}, theo phiếu`;
  const cards = report.raw.cases
    .map((c) => toCard(report, c, meta.notes))
    .sort((a, b) => a.rank - b.rank || a.c.code.localeCompare(b.c.code));
  const asset = (f: string) => readFileSync(join(__dirname, f), 'utf8');
  const count = (g: string) => cards.filter((x) => x.groups.includes(g)).length;
  const chip = (k: string, f: string, t: string) =>
    `<button type="button" data-k="${k}" data-f="${f}" aria-pressed="false">${t}</button>`;
  const cell = (v: number, cls = '') =>
    `<td class="n ${cls}" data-v="${v}">${v ? num(v) : ''}</td>`;
  const both = (g: Gap) =>
    `<td class="n" data-v="${g.short}" data-over="${g.over}">${gap(g)}</td>`;
  const rows = cards
    .map(
      (x, i) =>
        `<tr data-for="${esc(x.c.code)}"><td>${i + 1}</td><td><a href="#${esc(x.c.code)}">${esc(x.c.code)}</a>${x.list.length ? `<small class="tag">${esc(x.list[0].title)}${x.list.length > 1 ? `, và ${x.list.length - 1} điểm khác` : ''}</small>` : ''}</td><td class="l">${esc(x.c.customer)}<small>${esc(x.c.plate)}</small></td>${cell(x.c.total)}${cell(x.row.cells[8] as number)}${both(x.debt.customer)}${both(x.debt.insurer)}${both(x.debt.payable)}<td class="mine"></td></tr>`,
    )
    .join('');
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><style>${asset('card.css')}</style></head>
<body data-page="${esc(meta.db)}:${meta.month}"><nav><div class="chips">${chip('g', '', `Tất cả (${cards.length})`)}${GROUPS.map(([g, t]) => chip('g', g, `${t} (${count(g)})`)).join('')}</div><div class="chips" role="group" aria-label="Lọc theo trạng thái"><span>Trạng thái:</span>${chip('m', '', 'Tất cả')}${STATUSES.map(([s, t]) => chip('m', s, t)).join('')}</div><div class="chips"><input type="search" placeholder="Tìm phiếu, biển số, tên, số hóa đơn" aria-label="Tìm phiếu"><a href="bang.html">Bảng chi tiết, tải CSV</a><span id="progress"></span><span id="saved" role="status">Đang tải kết quả…</span></div>${legend()}</nav>
<main><h1>${title}</h1><p class="lead">Đọc từ ${esc(meta.db)} lúc ${esc(meta.at)}. Mỗi thẻ là một phiếu dịch vụ hoàn thành trong tháng. Trong thẻ, phần Thu ở trên, phần Chi ở dưới. Dòng vàng là điểm cần anh xem. Chọn Đúng ở cuối thẻ thì phiếu thành Đã chốt và rời nhóm Cần xem; chọn Sai hoặc Hỏi lại thì thành Đang xử lý. Kết quả tự lưu.</p>
<h2>Bảng tổng hợp</h2><div class="wide"><table id="sum"><thead><tr><th>#</th><th>Phiếu</th><th>Khách hàng</th><th class="n">Tiền phiếu</th><th class="n">Hóa đơn</th><th class="n">Thu khách</th><th class="n">Thu bảo hiểm</th><th class="n">Chi</th><th>Trạng thái</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><td></td><td colspan="2">Tổng đang hiện</td><td class="n"></td><td class="n"></td><td class="n"></td><td class="n"></td><td class="n"></td><td></td></tr></tfoot></table></div>
<h2>Chi tiết từng phiếu</h2><p class="lead" id="shown" aria-live="polite"></p>${cards.map((x, i) => cardHtml(x, i + 1)).join('\n')}</main><script>${asset('store.js')}${asset('card.js')}</script></body></html>`;
}
