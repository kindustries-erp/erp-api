import { readFileSync } from 'fs';
import { join } from 'path';
import {
  INVOICE_STATUS,
  type Gap,
  type PageRow,
  type Report,
  type RowGrade,
} from './build';
import { CATEGORIES, VERDICTS } from './work-rows';

export const LABEL: Record<RowGrade, string> = {
  OK: 'Đúng',
  REVIEW: 'Cần xem',
  WRONG: 'Sai',
  MISSING: 'Thiếu',
  INFO: 'Không xét',
  FULL: 'Đủ',
  SHORT: 'Còn thiếu',
  OVER: 'Dư',
  FREE: 'Chưa gắn',
  PART: 'Dùng một phần',
  USED: 'Đã dùng hết',
  EXCEED: 'Dùng vượt',
};

const esc = (s: string | number | null | undefined) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!,
  );
const num = (n: number) => Math.round(n).toLocaleString('vi-VN');
const isGap = (v: unknown): v is Gap => typeof v === 'object' && v !== null;
const gapParts = (v: Gap) =>
  [
    v.short ? { cls: 'short', text: `Thiếu ${num(v.short)}` } : null,
    v.over ? { cls: 'over', text: `Dư ${num(v.over)}` } : null,
  ].filter((x) => x !== null);
export const cellText = (v: PageRow['cells'][number]) =>
  isGap(v)
    ? gapParts(v)
        .map((x) => x.text)
        .join(', ')
    : String(v ?? '');
const day = (s: string) => s.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3/$2/$1');

/** Cột có `*` là tiền, có `~` là chữ dài. Tổng cột tiền chỉ cộng khi không lặp theo dòng (`*+`). `!`: ô thiếu, dư. */
export const TABS: {
  id: string;
  title: string;
  lead: string;
  rows: keyof Report;
  cols: string[];
  /** Bảng để tra: không có ô chốt và ghi chú, `grade` là tên cột tình trạng. */
  plain?: { grade: string };
}[] = [
  {
    id: 'phieu',
    title: 'Phiếu dịch vụ',
    rows: 'caseRows',
    lead: 'Mỗi dòng là một phiếu hoàn thành trong tháng. Kết luận lấy theo điểm nặng nhất của hóa đơn, sao kê và công nợ. Yêu cầu HĐ lấy từ ô "Khách muốn xuất hóa đơn" trên phiếu; phiếu ghi Không mà đúng ra phải xuất thì chọn Sai và ghi chú.',
    cols: [
      'Phiếu',
      'Biển số',
      '~Khách hàng',
      'Hoàn thành',
      '*+Tiền phiếu',
      'Yêu cầu HĐ',
      'Tình trạng HĐ',
      'Các hóa đơn',
      '*+Tiền hóa đơn',
      '*Chênh lệch HĐ',
      'Các phiếu thu',
      '*+KH phải thu',
      '*+KH đã thu',
      '!KH thiếu, dư',
      '*+BH phải thu',
      '*+BH đã thu',
      '!BH thiếu, dư',
      '*+Thu có sao kê',
      '*+Phải trả',
      '*+Đã chi',
      '!Trả thiếu, dư',
      '~Ghi nhận',
    ],
  },
  {
    id: 'doisoat',
    title: 'Đối soát',
    rows: 'itemRows',
    lead: 'Mỗi khoản phải thu, phải trả một hàng, giống sheet Đối soát của file Excel. Khoản có nhiều phiếu thu chi hoặc nhiều hóa đơn thì thêm hàng bên dưới; số phải thu trả và kết luận chỉ ghi ở hàng đầu.',
    plain: { grade: 'Hệ thống chấm' },
    cols: [
      'Phiếu',
      'Biển số',
      'Hạng mục',
      '~Đối tượng',
      'Kết luận',
      'Có xuất HĐ',
      '*+Phải thu, trả',
      'Mã thu chi',
      'Ngày',
      'Phương thức',
      '*+Tiền thu chi',
      'Mã sao kê',
      '*+Tiền sao kê',
      'Mã hóa đơn',
      '*+Tiền hóa đơn',
      '*+Đã thu, trả',
      '*+Còn lại',
      '*+Thiếu sao kê',
      '*+Thiếu hóa đơn',
      '~Ghi chú',
    ],
  },
  {
    id: 'congno',
    title: 'Công nợ',
    rows: 'debtRows',
    lead: 'Mỗi dòng là một khoản của một bên, theo sổ công nợ V2. Thiếu và dư tính riêng từng khoản, không bù qua lại. "Có thể trừ nhầm khoản": trong cùng phiếu có khoản thiếu đúng bằng khoản dư.',
    cols: [
      'Phiếu',
      'Biển số',
      '~Khách hàng',
      'Chiều',
      'Bên',
      '~Tên',
      '*+Phải thu, trả',
      '*+Đã thu, chi',
      '!Thiếu, dư',
      'Phiếu thu chi đã trừ',
      '~Ghi nhận',
    ],
  },
  {
    id: 'hoadon',
    title: 'Hóa đơn',
    rows: 'invoiceRows',
    lead: 'Từng liên kết phiếu dịch vụ với hóa đơn ở V1, và liên kết đó đã có ở V2 chưa. Phiếu thu và sao kê bên cạnh lấy theo cấn trừ, chưa cấn trừ thì ghép theo đúng số tiền.',
    cols: [
      'Phiếu',
      'Biển số phiếu',
      '~Khách hàng',
      '*Tiền phiếu',
      'Số HĐ',
      'Ngày HĐ',
      'Biển số HĐ',
      '~Người mua',
      '~Nội dung hóa đơn',
      '*+Tiền HĐ',
      'Phiếu thu',
      '~Nội dung phiếu thu',
      '*Tiền thu',
      'Dòng sao kê',
      '~Nội dung sao kê',
      'V2',
      '~Căn cứ',
    ],
  },
  {
    id: 'saoke',
    title: 'Thu và sao kê',
    rows: 'receiptRows',
    lead: 'Phiếu thu của các phiếu có hóa đơn, hóa đơn mà nó trả và dòng sao kê đang gắn. Hóa đơn lấy theo cấn trừ, chưa cấn trừ thì ghép theo đúng số tiền. Số tài khoản trong nội dung đã che, chỉ giữ 4 số cuối.',
    cols: [
      'Phiếu',
      'Biển số',
      'Phiếu thu',
      'Bên trả',
      '*+Tiền thu',
      'Ngày thu',
      '~Nội dung phiếu thu',
      'Số HĐ',
      '~Nội dung hóa đơn',
      '*Tiền HĐ',
      'Dòng sao kê',
      'Ngày sao kê',
      '*Tiền sao kê',
      '~Nội dung sao kê',
      'V2',
      '~Căn cứ',
    ],
  },
  {
    id: 'chuadung',
    title: 'Sao kê chưa dùng',
    rows: 'freeRows',
    lead: 'Dòng tiền vào có biển số xe của phiếu trong tháng nhưng chưa phiếu thu nào dùng. Có thể là tiền của lần sửa khác, kế toán xác nhận trước khi ghi thu.',
    cols: [
      'Phiếu',
      'Biển số',
      '~Khách hàng',
      '*Còn phải thu',
      'Dòng sao kê',
      'Ngày',
      '*+Số tiền',
      '~Nội dung',
    ],
  },
  {
    id: 'chi',
    title: 'Phiếu chi',
    rows: 'paymentRows',
    lead: 'Phiếu chi đã thanh toán của các phiếu trong tháng. Phần này chỉ liệt kê, chưa chấm đúng sai.',
    cols: [
      'Phiếu',
      'Biển số',
      'Phiếu chi',
      '~Loại chi',
      '~Người nhận',
      '~Nội dung phiếu chi',
      '*+Tiền chi',
      '*+Chưa trừ khoản nào',
      'Ngày chi',
      'Phương thức',
      'Sao kê',
    ],
  },
  {
    id: 'thuchi',
    title: 'Thu chi trong kỳ',
    rows: 'cashRows',
    lead: 'Mọi phiếu thu chi garage có ngày trong tháng, cộng phiếu của các phiếu dịch vụ hoàn thành trong tháng. "Chưa gắn" là không thuộc phiếu dịch vụ nào.',
    plain: { grade: 'Tình trạng' },
    cols: [
      'Phiếu dịch vụ',
      'Mã thu chi',
      'Ngày',
      'Loại',
      '~Đối tượng',
      '~Nội dung',
      'Phương thức',
      'Trạng thái',
      '*+Số tiền',
      '*+Đã trừ vào khoản',
      '*+Chưa trừ',
      'Mã sao kê',
    ],
  },
  {
    id: 'hdra',
    title: 'HĐ đầu ra',
    rows: 'outRows',
    lead: 'Mọi hóa đơn bán ra trong tháng, cộng hóa đơn đã gắn với phiếu trong tháng. Có cả hóa đơn không thuộc garage, nên "Chưa gắn" chưa phải là sai.',
    plain: { grade: 'Tình trạng' },
    cols: [
      'Phiếu dịch vụ',
      'Mã hóa đơn',
      'Ngày',
      '~Người mua',
      '*+Trước thuế',
      '*+Thuế',
      '*+Tổng tiền',
      '*+Điều chỉnh',
      'Hóa đơn thuế',
      '*+Đã cấn vào khoản',
      '*+Còn lại',
      'Sao kê đã cấn',
    ],
  },
  {
    id: 'hdvao',
    title: 'HĐ đầu vào',
    rows: 'inRows',
    lead: 'Hóa đơn mua vào trong tháng, để tra cứu. Đã bỏ hóa đơn VinFast. "Chưa gắn" ở bảng này không tính là lỗi.',
    plain: { grade: 'Tình trạng' },
    cols: [
      'Phiếu dịch vụ',
      'Mã hóa đơn',
      'Ngày',
      '~Người bán',
      '*+Trước thuế',
      '*+Thuế',
      '*+Tổng tiền',
      '*+Điều chỉnh',
      'Hóa đơn thuế',
      '*+Đã cấn vào khoản',
      '*+Còn lại',
      'Sao kê đã cấn',
    ],
  },
  {
    id: 'saoketrongky',
    title: 'Sao kê trong kỳ',
    rows: 'bankRows',
    lead: 'Mọi dòng sao kê và sổ quỹ trong tháng, cộng dòng đã gắn với phiếu trong tháng. Có cả tiền không thuộc garage. "Đã dùng" tính cả phiếu dịch vụ của tháng khác. Số tài khoản đã che, chỉ giữ 4 số cuối.',
    plain: { grade: 'Tình trạng' },
    cols: [
      'Phiếu dịch vụ',
      'Mã sao kê',
      'Ngày',
      'Nguồn',
      '~Đối tượng',
      '~Nội dung',
      '*+Tiền vào',
      '*+Tiền ra',
      'Loại',
      '*+Đã dùng',
      '*+Còn lại',
      'Hóa đơn đã cấn',
    ],
  },
];

/** Lựa chọn của người đối soát. Mã phải khớp `VERDICTS` ở `erp-web/vite/review-store.plugin.ts`. */
const CHOICES = [
  ['OK', 'Đúng'],
  ['WRONG', 'Sai'],
  ['ASK', 'Hỏi lại'],
];
const choiceButtons = (code: string) =>
  `<div class="pick" role="group" aria-label="Anh chốt ${esc(code)}">${CHOICES.map(([v, t]) => `<button type="button" data-pick="${v}" aria-pressed="false">${t}</button>`).join('')}<span class="seen" hidden>Đã xem</span></div>`;

const MARK = { PASS: '✓', FAIL: '✕', NA: '–' };
const STATE = { PASS: 'Đạt', FAIL: 'Không đạt', NA: 'Không xét' };
const checkCell = (r: PageRow) => {
  const list = (r.checks ?? []).map((c) => ({
    ...c,
    text: `${c.label}: ${STATE[c.state]}. ${c.detail}`,
  }));
  const chips = list.map(
    (c) =>
      `<button type="button" class="ck ${c.state}" title="${esc(c.text)}" aria-label="${esc(c.text)}">${MARK[c.state]} ${c.label}</button>`,
  );
  return `<td class="checks" data-text="${esc(list.map((c) => c.text).join('\n'))}"><div>${chips.join('')}</div><p class="why" hidden></p></td>`;
};
/** Nhãn để lọc: tình trạng hóa đơn và các chỉ tiêu không đạt. */
const tags = (r: PageRow) => [
  ...(r.tags ?? []),
  ...(r.invoiceStatus ? [`HD_${r.invoiceStatus}`] : []),
  // Lọc "Đã xuất" gồm cả phiếu lệch tiền
  ...(r.invoiceStatus === 'DIFF' ? ['HD_DONE'] : []),
  ...(r.checks ?? [])
    .filter((c) => c.state === 'FAIL')
    .map((c) => `FAIL_${c.id}`),
];
const chip = (group: string, value: string, text: string) =>
  `<button type="button" data-k="${group}" data-f="${value}" aria-pressed="false">${text}</button>`;
const splice = (cells: string[], ...extra: string[]) =>
  [cells[0], ...extra, ...cells.slice(1)].join('');

function table(
  tab: (typeof TABS)[number],
  rows: PageRow[],
  known: Set<string>,
): string {
  const checked = rows.some((r) => r.checks);
  // Kết luận, ô chốt và ô chỉ tiêu đứng ngay sau cột đầu, nên các cột sau lùi lại
  const cellAt = (i: number) => (i ? i + (tab.plain ? 1 : checked ? 3 : 2) : 0);
  const cols = tab.cols.map((c) => ({
    name: c.replace(/^[*~+!]+/, ''),
    gap: c.startsWith('!'),
    money: /^[*!]/.test(c),
    total: c.startsWith('*+'),
    long: c.startsWith('~'),
  }));
  const cls = (c: (typeof cols)[number]) => (c.money ? 'n' : c.long ? 'l' : '');
  const head = cols.map(
    (c, i) =>
      `<th class="${cls(c)}" aria-sort="none"><button type="button" data-sort="${cellAt(i)}">${c.name}</button></th>`,
  );
  const body = rows
    .map((r) => {
      const tds = r.cells.map((v, i) => {
        const c = cols[i];
        if (isGap(v)) {
          // Sắp xếp theo số còn thiếu trước, rồi tới số dư
          const parts = gapParts(v)
            .map((x) => `<span class="${x.cls}">${x.text}</span>`)
            .join('');
          return `<td class="n gap" data-v="${v.short || -v.over}" data-short="${v.short}" data-over="${v.over}" data-text="${esc(cellText(v))}">${parts}</td>`;
        }
        const text = c.money
          ? v === null
            ? ''
            : num(Number(v))
          : day(String(v ?? ''));
        if (i === 0) {
          // Phiếu của tháng khác không có trong trang nên chỉ ghi mã, không ghim được
          const codes = r.caseCode.split(' ').filter(Boolean);
          return `<td data-v="${esc(v)}">${codes.map((code) => (known.has(code) ? `<button type="button" class="pin" data-pin="${esc(code)}" title="Ghim phiếu này ở mọi bảng">${esc(code)}</button>` : esc(code))).join('\n')}</td>`;
        }
        return `<td class="${cls(c)}" data-v="${esc(v)}">${esc(text)}</td>`;
      });
      return `<tr data-key="${esc(r.key)}" data-g="${r.grade}" data-case="${esc(r.caseCode)}" ${r.direction ? ` data-dir="${r.direction}"` : ''} data-t="${tags(r).join(' ')}">${splice(tds, `<td><span class="g ${r.grade}">${LABEL[r.grade]}</span></td>`, tab.plain ? '' : `<td>${choiceButtons(r.caseCode)}</td>`, checked ? checkCell(r) : '')}${tab.plain ? '' : `<td><input type="text" class="note" maxlength="2000" aria-label="Ghi chú ${esc(r.caseCode)}"></td>`}</tr>`;
    })
    .join('\n');
  const foot = cols.map(
    (c, i) =>
      `<td class="${cls(c)}"${c.total ? ` data-sum="${cellAt(i)}"` : c.gap ? ` data-gap="${cellAt(i)}"` : ''}>${i === 0 ? 'Tổng đang hiện' : ''}</td>`,
  );
  return `<div class="wide"><table><thead><tr>${splice(head, `<th>${tab.plain?.grade ?? 'Hệ thống chấm'}</th>`, tab.plain ? '' : '<th>Anh chốt</th>', checked ? '<th>Từng chỉ tiêu</th>' : '')}${tab.plain ? '' : '<th>Ghi chú của anh</th>'}</tr></thead><tbody>${body}</tbody><tfoot><tr>${splice(foot, '<td></td>', tab.plain ? '' : '<td></td>', checked ? '<td></td>' : '')}${tab.plain ? '' : '<td></td>'}</tr></tfoot></table></div>`;
}

export function renderPage(
  report: Report,
  meta: { month: string; db: string; at: string; statementTo: string },
): string {
  const t = report.totals;
  const [y, m] = meta.month.split('-');
  const title = `Đối soát công nợ garage tháng ${Number(m)}/${y}`;
  const asset = (f: string) => readFileSync(join(__dirname, f), 'utf8');
  const same = Math.abs(t.receivableV1 - t.receivableV2) <= 1;
  const part = (x: {
    ok: number;
    review: number;
    wrong: number;
    missing: number;
  }) => `${x.ok} đúng, ${x.review} cần xem, ${x.wrong} sai, ${x.missing} thiếu`;
  const tiles = [
    ['Phiếu hoàn thành', String(t.cases), `Tổng ${num(t.caseAmount)}`],
    [
      'Phải xuất HĐ, chưa xuất',
      `${t.invoiceNeeded} phiếu`,
      `Tổng ${num(t.invoiceNeededAmount)}`,
    ],
    [
      'Liên kết hóa đơn',
      String(t.invoiceLinks),
      `${part(t.invoices)}. V2 đã gắn ${t.invoiceLinksV2}`,
    ],
    [
      'Phiếu thu có sao kê',
      String(t.receiptLinks),
      `${part(t.receipts)}. V2 đã gắn ${t.receiptLinksV2}`,
    ],
    [
      'Tiền thu có sao kê',
      num(t.receiptAmount),
      `Sao kê có đến ${day(meta.statementTo)}`,
    ],
  ];
  const sum = report.debtSummary;
  const summary = `<div class="wide sum"><table><thead><tr><th>Công nợ V2</th><th class="n">Số phiếu</th><th class="n">Phải thu, trả</th><th class="n">Đã thu, chi</th><th class="n">Còn thiếu</th><th class="n">Dư</th></tr></thead><tbody>${sum.groups
    .map(
      (g) =>
        `<tr><td>${g.name}</td><td class="n">${g.cases}</td><td class="n">${num(g.due)}</td><td class="n">${num(g.paid)}</td><td class="n${g.short ? ' short' : ''}">${num(g.short)}</td><td class="n${g.over ? ' over' : ''}">${num(g.over)}</td></tr>`,
    )
    .join(
      '',
    )}</tbody></table></div><p class="lead">Còn phải thu ở V1 ${same ? 'cùng số với V2' : `là ${num(t.receivableV1)}, khác V2 ${num(t.receivableV2)}`}. ${sum.swappedCases} phiếu có thể trừ nhầm khoản. Tiền chi chưa trừ vào khoản nào: ${num(sum.looseAmount)} ở ${sum.looseCases} phiếu.</p>`;
  const known = new Set<string>(report.raw.cases.map((c) => c.code));
  const sections = TABS.map((tab, i) => {
    const rows = report[tab.rows] as PageRow[];
    const grades = (Object.keys(LABEL) as RowGrade[]).filter((g) =>
      rows.some((r) => r.grade === g),
    );
    const chips = grades
      .map((g) =>
        chip(
          'g',
          g,
          `${LABEL[g]} (${rows.filter((r) => r.grade === g).length})`,
        ),
      )
      .join('');
    const byTag = (group: string, name: string, list: [string, string][]) => {
      const chips = list
        .map(([tag, label]) => ({
          tag,
          label,
          n: rows.filter((r) => tags(r).includes(tag)).length,
        }))
        .filter((x) => x.n)
        .map((x) => chip(group, x.tag, `${x.label} (${x.n})`));
      return chips.length
        ? `<div class="grp"><span class="sep">${name}</span>${chips.join('')}</div>`
        : '';
    };
    const invoiceChips = byTag('hd', 'Hóa đơn:', [
      ['HD_NEED', INVOICE_STATUS.NEED],
      ['HD_UNLINKED', INVOICE_STATUS.UNLINKED],
      ['HD_NONE', INVOICE_STATUS.NONE],
      ['HD_DONE', INVOICE_STATUS.DONE],
      ['HD_DIFF', 'Lệch tiền'],
    ]);
    const debtChips = byTag('cn', 'Công nợ:', [
      ['CN_KH_SHORT', 'KH còn thiếu'],
      ['CN_BH_SHORT', 'BH còn thiếu'],
      ['CN_IN_OVER', 'Thu dư'],
      ['CN_OUT_SHORT', 'Còn phải trả'],
      ['CN_OUT_OVER', 'Chi dư'],
      ['CN_SWAP', 'Có thể trừ nhầm khoản'],
      ['CN_LOOSE', 'Chi chưa trừ khoản nào'],
    ]);
    const partyChips = byTag('ben', 'Bên:', [
      ['BEN_KH', 'Khách hàng'],
      ['BEN_BH', 'Bảo hiểm'],
      ['BEN_STOCK', 'Vật tư kho'],
      ['BEN_SUPPLIER', 'Nhà cung cấp'],
      ['BEN_COMMISSION', 'Hoa hồng'],
    ]);
    const itemChips =
      byTag('kl', 'Kết luận:', VERDICTS) + byTag('hm', 'Hạng mục:', CATEGORIES);
    const failChips = byTag(
      'ck',
      'Không đạt:',
      (rows[0]?.checks ?? []).map((c): [string, string] => [
        `FAIL_${c.id}`,
        c.label,
      ]),
    );
    return `<section id="${tab.id}"${i ? '' : ' class="on"'}><h2>${tab.title}</h2><p class="lead">${tab.lead}</p><div class="bar"><input type="search" placeholder="Tìm phiếu, biển số, tên, số hóa đơn" aria-label="Tìm trong ${tab.title}"><button type="button" data-f="" aria-pressed="true">Tất cả (${rows.length})</button><span class="shown" aria-live="polite"></span><span class="progress" aria-live="polite"></span><button type="button" data-csv>Tải CSV</button><div class="grp"><span class="sep">${tab.plain?.grade ?? 'Hệ thống chấm'}:</span>${chips}</div>${tab.plain ? '' : `<div class="grp"><span class="sep">Anh chốt:</span>${chip('m', 'TODO', 'Chưa chốt')}${CHOICES.map(([v, t]) => chip('m', `MY_${v}`, t)).join('')}</div>`}${itemChips}${invoiceChips}${partyChips}${debtChips}${failChips}</div><p class="none" hidden></p>${rows.length ? table(tab, rows, known) : '<p>Không có dòng nào.</p>'}</section>`;
  }).join('');
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><style>${asset('client.css')}</style></head>
<body data-page="${esc(meta.db)}:${meta.month}"><header><nav>${TABS.map((x, i) => `<button type="button" data-tab="${x.id}" aria-selected="${!i}" data-title="${x.title}">${x.title}</button>`).join('')}</nav><div id="pinned" hidden><span>Đang xem <strong></strong></span><button type="button" data-step="-1">‹ Phiếu trước</button><button type="button" data-step="1">Phiếu sau ›</button><button type="button" data-unpin>Bỏ ghim</button></div><span id="saved" role="status">Đang tải kết quả…</span></header>
<main><h1>${title}, bảng chi tiết</h1><p><a href="index.html">Về trang theo phiếu</a>, <a href="excel.html">xem dạng Excel</a></p><p class="lead">Số liệu đọc từ ${esc(meta.db)} lúc ${esc(meta.at)}. Tháng tính theo ngày hoàn thành phiếu. Chọn Đúng, Sai hoặc Hỏi lại ở từng dòng, bấm lại để bỏ chọn. Lựa chọn và ghi chú tự lưu về máy chủ. Bấm mã phiếu để ghim và xem phiếu đó ở mọi bảng.</p>
<div class="tiles">${tiles.map(([a, b, c]) => `<div><small>${a}</small><strong>${b}</strong><span>${c}</span></div>`).join('')}</div>${summary}${sections}</main><script>${asset('store.js')}${asset('client.js')}</script></body></html>`;
}
