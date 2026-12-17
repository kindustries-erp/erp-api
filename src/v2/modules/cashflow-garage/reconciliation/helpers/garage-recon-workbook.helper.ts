import * as ExcelJS from 'exceljs';

import { buildImportTemplate } from '@/v2/core/xlsx-core';

import {
  GARAGE_PAYMENT_CONTENTS,
  GARAGE_PAYMENT_METHODS,
  GARAGE_RECEIPT_CONTENTS,
} from '../../rules/cashflow-catalog';
import {
  GARAGE_RECON_COLUMNS,
  GARAGE_RECON_LIST_SHEET,
  GARAGE_RECON_META_SHEET,
  GARAGE_RECON_SHEET,
  GARAGE_RECON_SPARE_ROWS,
  garageReconColumnLetter as col,
  type GarageReconColumnKey,
  type GarageReconSheetRow,
} from './garage-recon-columns';
import {
  GARAGE_RECON_COLUMN_NOTES,
  GARAGE_RECON_EXAMPLE_ROW,
  GARAGE_RECON_REQUIRED_KEYS,
} from './garage-recon-guide';
import {
  addGarageReconInvoiceSheet,
  type GarageReconInvoiceSheetRow,
} from './garage-recon-invoice-sheet.helper';
import {
  GARAGE_RECON_PAYER_LABELS,
  GARAGE_RECON_STATUS_LABELS,
  GARAGE_RECON_TYPE_LABELS,
} from './garage-recon-labels';

export interface GarageReconWorkbookData {
  batchId: string;
  rows: GarageReconSheetRow[];
  /** Dòng hóa đơn đã gắn cho sheet Hóa đơn. */
  invoiceRows?: GarageReconInvoiceSheetRow[];
}

const LOCKED_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFEDEDED' },
};
const EXAMPLE_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFFFF6D5' },
};
/** Hàng 1 tiêu đề, hàng 2 dòng ví dụ; dữ liệu từ hàng 3. */
export const GARAGE_RECON_FIRST_DATA_ROW = 3;
const MONEY: GarageReconColumnKey[] = [
  'caseTotal',
  'received',
  'outstanding',
  'amount',
];

function addList(
  wb: ExcelJS.Workbook,
  ws: ExcelJS.Worksheet,
  column: string,
  name: string,
  values: readonly string[],
): void {
  values.forEach((v, i) => (ws.getCell(`${column}${i + 1}`).value = v));
  const last = Math.max(values.length, 1);
  wb.definedNames.add(
    `'${GARAGE_RECON_LIST_SHEET}'!$${column}$1:$${column}$${last}`,
    name,
  );
}

function addLists(wb: ExcelJS.Workbook): void {
  const ws = wb.addWorksheet(GARAGE_RECON_LIST_SHEET, { state: 'hidden' });
  addList(wb, ws, 'A', 'loai', Object.values(GARAGE_RECON_TYPE_LABELS));
  addList(wb, ws, 'B', 'ben_tra', Object.values(GARAGE_RECON_PAYER_LABELS));
  addList(wb, ws, 'C', 'phuong_thuc', GARAGE_PAYMENT_METHODS);
  addList(wb, ws, 'D', 'noi_dung_thu', GARAGE_RECEIPT_CONTENTS);
  addList(wb, ws, 'E', 'noi_dung_chi', GARAGE_PAYMENT_CONTENTS);
  addList(wb, ws, 'F', 'trang_thai', Object.values(GARAGE_RECON_STATUS_LABELS));
}

const list = (formula: string): ExcelJS.DataValidation => ({
  type: 'list',
  allowBlank: true,
  formulae: [formula],
  showErrorMessage: true,
  errorTitle: 'Giá trị không hợp lệ',
  error: 'Chọn trong danh sách thả xuống',
});

/** Dropdown theo cột; công thức theo từng dòng để chép dòng vẫn đúng. */
export function garageReconValidation(
  key: GarageReconColumnKey,
  row: number,
): ExcelJS.DataValidation | null {
  switch (key) {
    case 'type':
      return list('loai');
    case 'payer':
      return list('ben_tra');
    case 'method':
      return list('phuong_thuc');
    case 'status':
      return list('trang_thai');
    case 'content': {
      const typeCell = `$${col('type')}${row}`;
      const payment = GARAGE_RECON_TYPE_LABELS.PAYMENT;
      return list(`IF(${typeCell}="${payment}",noi_dung_chi,noi_dung_thu)`);
    }
    case 'amount':
      return {
        type: 'decimal',
        operator: 'greaterThan',
        allowBlank: true,
        formulae: [0],
        showErrorMessage: true,
        errorTitle: 'Số tiền',
        error: 'Nhập số lớn hơn 0',
      };
    default:
      return null;
  }
}

/** Hàng 2: dòng ví dụ nền vàng nhạt, chữ nghiêng. */
function styleExampleRow(ws: ExcelJS.Worksheet): void {
  const row = ws.getRow(GARAGE_RECON_FIRST_DATA_ROW - 1);
  for (let c = 1; c <= GARAGE_RECON_COLUMNS.length; c++) {
    const cell = row.getCell(c);
    cell.fill = EXAMPLE_FILL;
    cell.font = { italic: true, color: { argb: 'FF7A6A2E' } };
  }
}

function decorate(
  wb: ExcelJS.Workbook,
  ws: ExcelJS.Worksheet,
  data: GarageReconWorkbookData,
): void {
  addLists(wb);
  wb
    .addWorksheet(GARAGE_RECON_META_SHEET, { state: 'veryHidden' })
    .getCell('A1').value = data.batchId;
  const filled = data.rows.length + GARAGE_RECON_FIRST_DATA_ROW - 1;
  const last = filled + GARAGE_RECON_SPARE_ROWS;
  for (const column of GARAGE_RECON_COLUMNS) {
    const letter = col(column.key);
    for (let row = 2; row <= last; row++) {
      const cell = ws.getCell(`${letter}${row}`);
      if (column.locked && row >= GARAGE_RECON_FIRST_DATA_ROW && row <= filled)
        cell.fill = LOCKED_FILL;
      const validation = garageReconValidation(column.key, row);
      if (validation) cell.dataValidation = validation;
    }
  }
  MONEY.forEach((key) => (ws.getColumn(col(key)).numFmt = '#,##0.##'));
  ws.getColumn(col('rowKey')).hidden = true;
  styleExampleRow(ws);
  ws.views = [
    { state: 'frozen', xSplit: 1, ySplit: GARAGE_RECON_FIRST_DATA_ROW - 1 },
  ];
  ws.autoFilter = `A1:${col('note')}1`;
  addGarageReconInvoiceSheet(wb, data.invoiceRows ?? []);
}

/** File đối chiếu thu chi PDV: sheet `Đối chiếu`, sheet `Hóa đơn`, danh mục ẩn, mã lô ở sheet veryHidden. */
export function buildGarageReconWorkbook(
  data: GarageReconWorkbookData,
): Promise<Buffer> {
  return buildImportTemplate<GarageReconSheetRow>(
    {
      columns: GARAGE_RECON_COLUMNS.map((c) => ({
        key: c.key,
        header: c.header,
        width: c.width,
        type: 'string' as const,
        required: GARAGE_RECON_REQUIRED_KEYS.includes(c.key),
        note: GARAGE_RECON_COLUMN_NOTES[c.key],
      })),
    },
    {
      sheetName: GARAGE_RECON_SHEET,
      exampleRows: [GARAGE_RECON_EXAMPLE_ROW, ...data.rows],
      decorate: (wb, ws) => decorate(wb, ws, data),
    },
  );
}
