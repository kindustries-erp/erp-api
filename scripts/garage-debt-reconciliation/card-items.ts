import type { WorkItem } from './work';
import { CATEGORIES, itemTags, VERDICTS, verdictTags } from './work-rows';

const esc = (s: string | number | null | undefined) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!,
  );
const num = (n: number) => Math.round(n).toLocaleString('vi-VN');
const day = (s: string) => s.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3/$2/$1');

/** Số tiền kèm trong nhãn, để không phải thêm cột cho từng loại thiếu. */
const amountOf = (x: WorkItem, tag: string) =>
  ({
    KL_DUE: x.left,
    KL_PAY: x.left,
    KL_IN_OVER: -x.left,
    KL_OUT_OVER: -x.left,
    KL_BANK: x.noStatement,
    KL_BILL: x.noInvoice,
  })[tag];
const verdict = (x: WorkItem) => {
  const tags = verdictTags(x);
  return x.verdicts
    .map((v, i) => {
      const n = amountOf(x, tags[i]);
      return `<b class="kl ${tags[i]}">${esc(v)}${n ? ` ${num(n)}` : ''}</b>`;
    })
    .join('');
};

/** Mã chứng từ, dòng nhỏ bên dưới là ngày và phần tiền dùng cho khoản này. */
const doc = (code: string | undefined, ...small: (string | false)[]) =>
  code
    ? `${esc(code)}<small>${small.filter(Boolean).map(String).map(esc).join(', ')}</small>`
    : '';
const used = (n: number, total: number) =>
  Math.abs(n - total) > 1 && `dùng ${num(n)}`;

/** Các ô chung của bảng đầu trang và bảng trong thẻ. */
function cells(x: WorkItem): string {
  const { voucher: v, statement: s, invoice: i } = x;
  const pending = v && v.status !== 'PAID' && 'chưa thanh toán';
  return `<td class="l">${x.first ? `${esc(x.label)}<small>${esc(x.party)}</small>` : ''}</td><td>${x.first ? verdict(x) : ''}</td><td class="n">${x.first ? num(x.amount) : ''}</td><td>${doc(v?.code, v ? day(v.date) : '', v?.method ?? '', pending ?? false)}</td><td class="n">${v ? num(x.cash) : ''}</td><td>${doc(s?.code, s ? day(s.date) : '', s ? used(x.statementAmount, s.inflow + s.outflow) : '')}</td><td>${doc(i?.code, i ? day(i.date) : '', i ? used(x.invoiceAmount, i.preTax + i.vat + i.adjustment) : '')}</td><td class="n">${x.first ? num(x.left) : ''}</td>`;
}
const HEAD =
  '<th>Khoản</th><th>Kết luận</th><th class="n">Phải thu, trả</th><th>Phiếu thu chi</th><th class="n">Đã thu, trả</th><th>Sao kê</th><th>Hóa đơn</th><th class="n">Còn lại</th>';

const row = (x: WorkItem, lead = '', attrs = '') =>
  `<tr class="${x.first ? '' : 'more'}"${attrs}>${lead}${cells(x)}</tr>`;

/** Bảng theo khoản của một phiếu, đứng đầu thẻ. */
export const caseItems = (items: WorkItem[]) =>
  items.length
    ? `<div class="tbl items"><table><thead><tr>${HEAD}</tr></thead><tbody>${items.map((x) => row(x)).join('')}</tbody></table></div>`
    : '';

/** Bảng Đối soát đầu trang: mọi khoản của mọi phiếu, theo thứ tự thẻ. */
export function itemsTable(
  cards: { c: Record<string, any>; items: WorkItem[] }[],
): string {
  const body = cards
    .flatMap(({ c, items }) =>
      items.map((x, i) =>
        row(
          x,
          `<td>${i ? '' : `<a href="#${esc(c.code)}">${esc(c.code)}</a><small>${esc(c.customer)}</small><small>${esc(c.plate)}</small>`}</td>`,
          ` data-for="${esc(c.code)}" data-t="${itemTags(x).join(' ')}" data-dir="${x.receivable ? 'in' : 'out'}"${x.first ? ` data-first data-due="${x.amount}" data-paid="${x.paid}" data-left="${x.left}"` : ''}`,
        ),
      ),
    )
    .join('');
  const foot = (dir: string, name: string) =>
    `<tr data-dir="${dir}"><td>${name}</td><td></td><td></td><td class="n" data-total="due"></td><td></td><td class="n" data-total="paid"></td><td></td><td></td><td class="n" data-total="left"></td></tr>`;
  return `<div class="wide tall"><table id="items"><thead><tr><th>Phiếu</th>${HEAD}</tr></thead><tbody>${body}</tbody><tfoot>${foot('in', 'Tổng thu')}${foot('out', 'Tổng chi')}</tfoot></table></div>`;
}

/** Hai hàng nút lọc theo khoản. Số trên nút do `card.js` đếm lại theo khoản. */
export function itemFilters(items: WorkItem[]): string {
  const has = (tag: string) => items.some((x) => itemTags(x).includes(tag));
  const group = (k: string, name: string, list: [string, string][]) =>
    `<div class="chips" role="group" aria-label="Lọc theo ${name.toLowerCase()}"><span>${name}:</span><button type="button" data-k="${k}" data-f="" aria-pressed="true">Tất cả</button>${list
      .filter(([tag]) => has(tag))
      .map(
        ([tag, text]) =>
          `<button type="button" data-k="${k}" data-f="${tag}" aria-pressed="false">${text}</button>`,
      )
      .join('')}</div>`;
  return group('v', 'Kết luận', VERDICTS) + group('c', 'Hạng mục', CATEGORIES);
}
