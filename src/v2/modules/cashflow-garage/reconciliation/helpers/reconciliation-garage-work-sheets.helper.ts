import type * as ExcelJS from 'exceljs';

import { GARAGE_PAYMENT_METHODS } from '../../rules/cashflow-catalog';
import { statusLabel } from './reconciliation-garage-labels';
import {
  calculateWork,
  countedStatementAmount,
  WORK_BANK_METHOD,
  WORK_NO_DEBT,
  type WorkResult,
} from './reconciliation-garage-work-calc.helper';
import {
  WORK_CASE_CANCELLED,
  WORK_CASE_DONE,
  WORK_COLUMNS,
  WORK_FIRST_ROW,
  WORK_HEADER_ROW,
  WORK_SHEETS,
  WORK_SPARE_ROWS,
  WORK_SPLIT_BY,
  WORK_SPLIT_LABELS,
  workColumnIndex,
  workColumnLetter,
  type WorkColumn,
  type WorkSheetKey,
} from './reconciliation-garage-work-columns';
import {
  createWorkFormulas,
  type WorkFormulas,
  type WorkFormulaSet,
} from './reconciliation-garage-work-formulas.helper';
import {
  countedInvoiceAmount,
  voucherCategory,
} from './reconciliation-garage-work-rows.helper';
import {
  WORK_CATEGORY_LABELS,
  type WorkAccess,
  type WorkCase,
  type WorkInvoice,
  type WorkRow,
  type WorkSources,
} from './reconciliation-garage-work.types';

export interface WorkWorkbookData {
  cases: WorkCase[];
  rows: WorkRow[];
  sources: WorkSources;
  access: WorkAccess;
}

type Value = string | number | Date | null;
/** Giá trị theo khóa cột. Cột có công thức thì đây là kết quả ghi sẵn. */
type Line = Record<string, Value>;

const NO_ACCESS = 'Không có quyền xem';
const RATES = [0, 0.05, 0.08, 0.1];

const day = (iso: string | null): Date | null =>
  iso ? new Date(`${iso}T00:00:00Z`) : null;
/** Làm tròn như hàm ROUND của Excel: nửa đơn vị ra xa số 0. */
const round = (n: number) => Math.sign(n) * Math.round(Math.abs(n));
const cents = (n: number) => Math.round(n * 100) / 100;

const CASE_STATUS: Record<string, string> = {
  INTAKE: 'Tiếp nhận',
  QUOTED: 'Báo giá',
  IN_PROGRESS: 'Đang sửa',
  COMPLETED: WORK_CASE_DONE,
  CANCELLED: WORK_CASE_CANCELLED,
};

/** Thuế suất chuẩn gần nhất; thuế ghép nhiều mức thì để 0 và toàn bộ thuế nằm ở cột Điều chỉnh thuế. */
function nearestRate(preTax: number, vat: number): number {
  if (!preTax) return 0;
  const rate = vat / preTax;
  return RATES.find((r) => Math.abs(r - rate) < 0.002) ?? 0;
}

function workLines(rows: WorkRow[], result: WorkResult, cases: WorkCase[]) {
  const byCode = new Map(cases.map((c) => [c.code, c]));
  return rows.map((r, i): Line => {
    const calc = result.rows[i];
    const info = byCode.get(r.caseCode);
    return {
      stt: i + 1,
      caseCode: r.caseCode,
      category: WORK_CATEGORY_LABELS[r.category],
      party: r.party,
      plate: info?.plate || '-',
      issues: info?.issuesInvoice ? 'Có' : 'Không',
      amount: r.amount,
      voucherCode: r.voucherCode,
      statementCode: r.statementCode,
      invoiceCode: r.invoiceCode,
      upload: '',
      note: r.note || null,
      voucherShare: r.voucherShare,
      invoiceShare: r.invoiceShare,
      rowKey: i + 1,
      ...calc,
      paid: calc.paid ?? '',
      left: calc.left ?? '',
      noInvoice: calc.noInvoice ?? '',
    };
  });
}

/** Hàng trống cuối sheet: kết quả của công thức khi chưa điền gì. */
const spareLine = (): Line => ({
  stt: '',
  plate: '',
  issues: '',
  cash: 0,
  method: '',
  statement: 0,
  invoice: 0,
  noStatement: 0,
  paid: '',
  left: '',
  noInvoice: '',
  verdict: '',
  upload: '',
});

function infoLine(c: WorkCase, index: number, result: WorkResult): Line {
  const own = result.cases.get(c.code)!;
  const preTax = cents(c.total - c.vat);
  const vatRate = nearestRate(preTax, c.vat);
  const { amount, paid, left } = own;
  const received = paid.CUSTOMER + paid.INSURER;
  const spent = paid.SUPPLIER + paid.COMMISSION;
  const payable = amount.SUPPLIER + amount.COMMISSION;
  const profit = c.status === 'COMPLETED' ? preTax - c.cost : 0;
  const none =
    !amount.CUSTOMER && !amount.INSURER && !payable && !received && !spent;
  return {
    stt: index + 1,
    caseCode: c.code,
    // Biển số trống phải là ô có chữ, để INDEX bên Đối soát không trả 0.
    plate: c.plate || '-',
    customer: c.customer,
    payer: c.insurer,
    model: c.model,
    chassis: c.chassis,
    classification: c.classification,
    status: CASE_STATUS[c.status] ?? c.status,
    caseDate: day(c.caseDate),
    completedDate: day(c.completedDate),
    issues: c.issuesInvoice ? 'Có' : 'Không',
    aging: c.agingDays,
    service: c.service,
    parts: c.parts,
    discount: cents(preTax - c.service - c.parts),
    preTax,
    vatRate,
    vatAdjust: cents(c.vat - round(preTax * vatRate)),
    vat: c.vat,
    total: c.total,
    receivableCustomer: amount.CUSTOMER,
    receivableInsurer: amount.INSURER,
    received,
    receivableLeft: left.CUSTOMER + left.INSURER,
    supplier: amount.SUPPLIER,
    commission: amount.COMMISSION,
    payable,
    paid: spent,
    payableLeft: left.SUPPLIER + left.COMMISSION,
    cost: c.cost,
    profit,
    margin: preTax ? profit / preTax : 0,
    verdict: none
      ? WORK_NO_DEBT
      : own.open
        ? `Còn ${own.open} hạng mục chưa khớp`
        : 'Khớp',
    branch: c.branch,
  };
}

type Use = { amount: number; caseCode: string } | undefined;
const usageOf = (counted: number, use: Use, none: string): Line => ({
  counted,
  used: use?.amount ?? 0,
  left: counted - (use?.amount ?? 0),
  usedBy: use?.caseCode ?? none,
});

function cashLines(data: WorkWorkbookData, result: WorkResult): Line[] {
  const codes = new Map(data.cases.map((c) => [c.id, c.code]));
  const placed = new Map<string, WorkRow>();
  for (const r of data.rows) {
    if (r.voucherId && !placed.has(r.voucherId)) placed.set(r.voucherId, r);
  }
  return data.sources.vouchers.map((v) => {
    const row = placed.get(v.id);
    const cases = v.caseIds.map((id) => codes.get(id) ?? 'Phiếu ngoài file');
    const category = v.caseIds.length
      ? WORK_CATEGORY_LABELS[row?.category ?? voucherCategory(v)]
      : null;
    return {
      code: v.code,
      date: day(v.date),
      type: v.type === 'RECEIPT' ? 'Thu' : 'Chi',
      cases: [...new Set(cases)].join(', ') || null,
      category,
      party: v.party,
      content: v.content,
      method: v.method,
      amount: v.amount,
      status: statusLabel(v.status),
      place:
        v.method === WORK_BANK_METHOD ? 'Sao kê ngân hàng' : 'Ngoài sao kê',
      ...usageOf(
        v.status === 'PAID' ? v.amount : 0,
        result.used.cash.get(v.code),
        cases.length ? 'Chưa vào hạng mục' : 'Chưa gắn phiếu',
      ),
    };
  });
}

const invoiceLine = (i: WorkInvoice, result: WorkResult): Line => ({
  code: i.code,
  date: day(i.date),
  party: i.party,
  taxCode: i.taxCode,
  preTax: i.preTax,
  vatRate: i.vatRate,
  vatAdjust: cents(i.vat - round(i.preTax * i.vatRate)),
  vat: i.vat,
  total: cents(i.preTax + i.vat),
  adjustment: i.adjustment || null,
  state: i.state,
  ...usageOf(
    countedInvoiceAmount(i),
    result.used.invoice.get(i.code),
    'Chưa gắn',
  ),
});

const bankLines = (sources: WorkSources, result: WorkResult): Line[] =>
  sources.statements.map((s) => ({
    code: s.code,
    date: day(s.date),
    source: s.source === 'BANK' ? 'Ngân hàng' : 'Sổ quỹ',
    party: s.party,
    content: s.content,
    inflow: s.inflow,
    outflow: s.outflow,
    state: s.internal ? 'Chuyển nội bộ' : 'Tính đủ',
    ...usageOf(
      countedStatementAmount(s),
      result.used.statement.get(s.code),
      'Chưa gắn',
    ),
  }));

const NUM_FMT: Record<WorkColumn['format'], string> = {
  money: '#,##0',
  percent: '0.0%',
  date: 'dd/mm/yyyy',
  int: '0',
  text: '@',
};
const solid = (argb: string): ExcelJS.Fill => ({
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb },
});
const FILLS = {
  total: solid('FFFDE4D0'),
  calc: solid('FFF7F7F7'),
  fill: solid('FFFFF9DB'),
  header: solid('FFE6F4F2'),
};
const LINE = { style: 'thin' as const, color: { argb: 'FFD9D9D9' } };
const BORDER = { top: LINE, left: LINE, bottom: LINE, right: LINE };
const BOLD = { bold: true };

/** Kiểu ô dùng chung theo cột, không tạo đối tượng mới cho từng ô. */
const styleOf = (c: WorkColumn, formula: boolean): Partial<ExcelJS.Style> => ({
  // Ô công thức không để định dạng Chữ: Excel sẽ hiện công thức thay vì kết quả khi sửa ô.
  numFmt: c.format === 'text' && formula ? 'General' : NUM_FMT[c.format],
  border: BORDER,
  ...(c.tone ? { fill: FILLS[c.tone] } : {}),
});

function writeSheet(
  wb: ExcelJS.Workbook,
  sheet: WorkSheetKey,
  lines: Line[],
  formulasAt: (row: number) => WorkFormulas,
  set: WorkFormulaSet,
  emptyText: string | null,
): ExcelJS.Worksheet {
  const columns = WORK_COLUMNS[sheet];
  const labelColumn = workColumnIndex(
    sheet,
    sheet === 'work' || sheet === 'info' ? 'caseCode' : 'code',
  );
  const ws = wb.addWorksheet(WORK_SHEETS[sheet], {
    views: [
      { state: 'frozen', xSplit: labelColumn + 1, ySplit: WORK_HEADER_ROW },
    ],
  });
  const formulaKeys = new Set(Object.keys(formulasAt(WORK_FIRST_ROW)));
  columns.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    col.width = c.width;
    if (c.hidden) col.hidden = true;
  });
  const styles = columns.map((c) => styleOf(c, formulaKeys.has(c.key)));
  lines.forEach((line, i) => {
    const rowNo = WORK_FIRST_ROW + i;
    const formulas = formulasAt(rowNo);
    const row = ws.getRow(rowNo);
    columns.forEach((c, j) => {
      const cell = row.getCell(j + 1);
      cell.style = styles[j];
      const value = line[c.key] ?? null;
      const formula = formulas[c.key];
      if (formula) {
        cell.value = { formula, result: value ?? '' } as ExcelJS.CellValue;
      } else if (value !== null && value !== '') cell.value = value;
    });
  });
  if (!lines.length && emptyText) {
    ws.getRow(WORK_FIRST_ROW).getCell(labelColumn + 1).value = emptyText;
  }

  const split = WORK_SPLIT_BY[sheet];
  const parts: (string | null)[] = split ? [...WORK_SPLIT_LABELS] : [null];
  const counted = lines.filter((l) => l.status !== WORK_CASE_CANCELLED);
  const partOf = (line: Line) =>
    split ? String(line[split] ?? '').slice(0, 3) : null;
  const header = ws.getRow(WORK_HEADER_ROW);
  header.height = 32;
  columns.forEach((c, j) => {
    const cell = header.getCell(j + 1);
    cell.value = c.header;
    cell.style = {
      font: BOLD,
      fill: FILLS.header,
      border: BORDER,
      alignment: { wrapText: true, vertical: 'middle' },
    };
    parts.forEach((part, p) => {
      const sumCell = ws.getRow(p + 1).getCell(j + 1);
      sumCell.style = {
        font: BOLD,
        fill: FILLS.total,
        border: BORDER,
        numFmt: NUM_FMT.money,
      };
      if (j === labelColumn) {
        sumCell.value = part
          ? `Tổng ${part.toLowerCase()}`
          : sheet === 'info'
            ? 'Tổng (trừ hủy)'
            : 'Tổng';
      }
      if (!c.sum) return;
      sumCell.value = {
        formula: set.total(sheet, c.key, part),
        result: counted.reduce(
          (total, l) =>
            partOf(l) === part ? total + (Number(l[c.key]) || 0) : total,
          0,
        ),
      };
    });
  });
  const lastColumn = columns.length;
  const lastRow = WORK_FIRST_ROW + Math.max(1, lines.length) - 1;
  ws.autoFilter = {
    from: { row: WORK_HEADER_ROW, column: 1 },
    to: { row: lastRow, column: lastColumn },
  };
  highlightActiveCell(ws, lastRow, lastColumn);
  return ws;
}

/** Tô hàng và cột của ô đang chọn, không macro: đổi theo khi điền ô hoặc bấm F9. */
function highlightActiveCell(
  ws: ExcelJS.Worksheet,
  lastRow: number,
  lastColumn: number,
): void {
  ws.addConditionalFormatting({
    ref: `A${WORK_FIRST_ROW}:${ws.getColumn(lastColumn).letter}${lastRow}`,
    rules: [
      {
        type: 'expression',
        priority: 1,
        formulae: ['OR(CELL("row")=ROW(),CELL("col")=COLUMN())'],
        style: {
          fill: {
            type: 'pattern',
            pattern: 'solid',
            bgColor: { argb: 'FFD9F2EE' },
          },
        },
      },
    ],
  });
}

/** Danh sách chọn trên sheet Đối soát, khai theo cả cột để file nhẹ. */
function addDropdowns(
  ws: ExcelJS.Worksheet,
  set: WorkFormulaSet,
  rowCount: number,
): void {
  const { dataValidations } = ws as unknown as {
    dataValidations: {
      add: (range: string, rule: ExcelJS.DataValidation) => void;
    };
  };
  const add = (key: string, formula: string) => {
    const c = workColumnLetter('work', key);
    dataValidations.add(
      `${c}${WORK_FIRST_ROW}:${c}${WORK_FIRST_ROW + rowCount - 1}`,
      {
        type: 'list',
        allowBlank: true,
        showErrorMessage: false,
        formulae: [formula],
      },
    );
  };
  const category = `$${workColumnLetter('work', 'category')}${WORK_FIRST_ROW}`;
  add('caseCode', set.range('info', 'caseCode'));
  add('category', `"${Object.values(WORK_CATEGORY_LABELS).join(',')}"`);
  add('voucherCode', set.range('cash', 'code'));
  add('newMethod', `"${GARAGE_PAYMENT_METHODS.join(',')}"`);
  add('statementCode', set.range('bank', 'code'));
  add(
    'invoiceCode',
    `IF(LEFT(${category},3)="Thu",${set.range('out', 'code')},${set.range('in', 'code')})`,
  );
}

/** Thêm sáu sheet đối soát vào đầu file. */
export function addReconciliationGarageWorkSheets(
  wb: ExcelJS.Workbook,
  data: WorkWorkbookData,
): void {
  const { cases, rows, sources, access } = data;
  const checks = { statement: access.bank, invoice: access.invoices };
  const result = calculateWork(rows, cases, sources, checks);
  const outgoing = sources.invoices.filter((i) => i.direction === 'OUT');
  const incoming = sources.invoices.filter((i) => i.direction === 'IN');
  const work = [
    ...workLines(rows, result, cases),
    ...Array.from({ length: WORK_SPARE_ROWS }, spareLine),
  ];
  const set = createWorkFormulas(
    {
      work: work.length,
      info: cases.length,
      cash: sources.vouchers.length,
      out: outgoing.length,
      in: incoming.length,
      bank: sources.statements.length,
    },
    checks,
  );
  const invoiceEmpty = access.invoices ? null : NO_ACCESS;
  const workSheet = writeSheet(wb, 'work', work, set.work, set, null);
  addDropdowns(workSheet, set, work.length);
  writeSheet(
    wb,
    'info',
    cases.map((c, i) => infoLine(c, i, result)),
    set.info,
    set,
    null,
  );
  writeSheet(wb, 'cash', cashLines(data, result), set.cash, set, null);
  for (const [sheet, list] of [
    ['out', outgoing],
    ['in', incoming],
  ] as const) {
    writeSheet(
      wb,
      sheet,
      list.map((i) => invoiceLine(i, result)),
      (row) => set.invoice(sheet, row),
      set,
      invoiceEmpty,
    );
  }
  writeSheet(
    wb,
    'bank',
    bankLines(sources, result),
    set.bank,
    set,
    access.bank || access.cash ? null : NO_ACCESS,
  );
}
