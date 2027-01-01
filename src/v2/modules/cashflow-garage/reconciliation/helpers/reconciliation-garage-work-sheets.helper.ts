import type * as ExcelJS from 'exceljs';

import { GARAGE_PAYMENT_METHODS } from '../../rules/cashflow-catalog';
import {
  WORK_CASE_CANCELLED,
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
  buildWorkLines,
  type WorkLine,
  type WorkWorkbookData,
} from './reconciliation-garage-work-lines.helper';
import { WORK_CATEGORY_LABELS } from './reconciliation-garage-work.types';

export type { WorkWorkbookData };

const NO_ACCESS = 'Không có quyền xem';

/** Hàng trống cuối sheet: kết quả của công thức khi chưa điền gì. */
const spareLine = (): WorkLine => ({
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
  lines: WorkLine[],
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
  const partOf = (line: WorkLine) =>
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
  const { access } = data;
  const lines = buildWorkLines(data);
  const work = [
    ...lines.work,
    ...Array.from({ length: WORK_SPARE_ROWS }, spareLine),
  ];
  const set = createWorkFormulas(
    {
      work: work.length,
      info: lines.info.length,
      cash: lines.cash.length,
      out: lines.out.length,
      in: lines.in.length,
      bank: lines.bank.length,
    },
    { statement: access.bank, invoice: access.invoices },
  );
  const invoiceEmpty = access.invoices ? null : NO_ACCESS;
  const workSheet = writeSheet(wb, 'work', work, set.work, set, null);
  addDropdowns(workSheet, set, work.length);
  writeSheet(wb, 'info', lines.info, set.info, set, null);
  writeSheet(wb, 'cash', lines.cash, set.cash, set, null);
  for (const sheet of ['out', 'in'] as const) {
    writeSheet(
      wb,
      sheet,
      lines[sheet],
      (row) => set.invoice(sheet, row),
      set,
      invoiceEmpty,
    );
  }
  writeSheet(
    wb,
    'bank',
    lines.bank,
    set.bank,
    set,
    access.bank || access.cash ? null : NO_ACCESS,
  );
}
