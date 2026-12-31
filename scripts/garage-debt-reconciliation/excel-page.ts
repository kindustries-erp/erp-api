import { readFileSync } from 'fs';
import { join } from 'path';
import { getExcelColumnLetter } from '../../src/v2/modules/cases-garage/export/excel/excel-layout.helper';
import { WORK_COLUMNS } from '../../src/v2/modules/cashflow-garage/reconciliation/helpers/reconciliation-garage-work-columns';
import type { Report } from './build';
import type { Verdicts } from './cards';
import type { Sheet } from './sheets';

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!,
  );

/** Sheet Đối soát thêm nhận định và ô chốt ở hàng đầu mỗi phiếu, dùng chung `ket-qua.json` với hai trang kia. */
function withReview(sheet: Sheet, report: Report, notes: Verdicts): Sheet {
  const first = WORK_COLUMNS.work.length + 1;
  const extra = [
    ['verdictNote', 'Nhận định', 44, 'text'],
    ['pick', 'Anh chốt', 14, 'pick'],
    ['memo', 'Ghi chú của anh', 40, 'memo'],
  ] as const;
  let last = '';
  return {
    ...sheet,
    columns: [
      ...sheet.columns,
      ...extra.map(([key, header, width, format], i) => ({
        key,
        header,
        width,
        format,
        letter: getExcelColumnLetter(first + i),
      })),
    ],
    rows: sheet.rows.map((row, i) => {
      const { caseId } = report.items[i];
      if (caseId === last) return [...row, null, null, null];
      last = caseId;
      const code = report.raw.cases.find((c) => c.id === caseId)!.code;
      const key = `case:${caseId}`;
      return [...row, notes[code]?.join('. ') ?? null, key, key];
    }),
  };
}

/** Trang dạng bảng tính: mỗi sheet của file Excel một tab ở dưới. Phần hiển thị ở `excel.js`. */
export function renderExcelPage(
  report: Report,
  meta: { month: string; db: string; at: string; notes: Verdicts },
): string {
  const [y, m] = meta.month.split('-');
  const title = `Đối soát garage ${Number(m)}/${y}`;
  const sheets = report.sheets.map((s) =>
    s.key === 'work' ? withReview(s, report, meta.notes) : s,
  );
  const asset = (f: string) => readFileSync(join(__dirname, f), 'utf8');
  // Chặn "</script>" trong nội dung chuyển khoản
  const json = JSON.stringify(sheets).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><style>${asset('excel.css')}</style></head>
<body data-page="${esc(meta.db)}:${meta.month}"><header><h1>${title}</h1><input type="search" placeholder="Tìm trong sheet này" aria-label="Tìm trong sheet này"><button type="button" id="clear" hidden>Bỏ lọc</button><span id="shown" aria-live="polite"></span><a href="index.html">Xem theo thẻ</a><span class="at">Số liệu lúc ${esc(meta.at)}</span><span id="saved" role="status">Đang tải kết quả…</span></header>
<div id="bar"><output id="ref"></output><div id="full"></div></div>
<main id="grid" tabindex="0" aria-label="Bảng tính"></main>
<nav role="tablist" aria-label="Các sheet"></nav>
<div id="menu" hidden></div>
<script type="application/json" id="data">${json}</script><script>${asset('store.js')}${asset('excel.js')}</script></body></html>`;
}
