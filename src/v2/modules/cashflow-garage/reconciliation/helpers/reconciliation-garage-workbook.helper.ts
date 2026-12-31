import * as ExcelJS from 'exceljs';

import type { PeriodCasePnlRow } from '@/v2/modules/cases-garage/dto/period-report.types';
import {
  addCasePnlSums,
  applyCasePnlSheetLayout,
  casePnlCellValues,
  casePnlColumnLetter,
  createCasePnlSums,
  styleCasePnlCells,
} from '@/v2/modules/cases-garage/export/case-pnl-sheet.helper';
import { initSheetStructure } from '@/v2/modules/cases-garage/export/excel/excel-layout.helper';

import {
  GARAGE_PAYMENT_CONTENTS,
  GARAGE_PAYMENT_METHODS,
  GARAGE_RECEIPT_CONTENTS,
} from '../../rules/cashflow-catalog';
import {
  RECONCILIATION_GARAGE_LIST_SHEET,
  RECONCILIATION_GARAGE_META_SHEET,
  RECONCILIATION_GARAGE_SHEET,
  RECONCILIATION_GARAGE_PNL_KEYS,
  RECONCILIATION_GARAGE_SHEET_COLUMNS,
  RECONCILIATION_GARAGE_SPARE_ROWS,
  RECONCILIATION_GARAGE_ZONE_COLORS,
  reconciliationGarageColumnLetter as col,
  isReconciliationGarageCaseRowKey,
  type ReconciliationGarageColumnKey,
  type ReconciliationGarageSheetRow,
} from './reconciliation-garage-columns';
import {
  RECONCILIATION_GARAGE_COLUMN_NOTES,
  RECONCILIATION_GARAGE_EXAMPLE_ROW,
  RECONCILIATION_GARAGE_REQUIRED_KEYS,
  RECONCILIATION_GARAGE_REQUIRED_MARK,
} from './reconciliation-garage-guide';
import {
  addReconciliationGarageInvoiceSheet,
  RECONCILIATION_GARAGE_INVOICE_SHEET,
  type ReconciliationGarageInvoiceSheetRow,
} from './reconciliation-garage-invoice-sheet.helper';
import {
  RECONCILIATION_GARAGE_PAYER_LABELS,
  RECONCILIATION_GARAGE_STATUS_LABELS,
  RECONCILIATION_GARAGE_TYPE_LABELS,
} from './reconciliation-garage-labels';

import {
  addReconciliationGarageWorkSheets,
  type WorkWorkbookData,
} from './reconciliation-garage-work-sheets.helper';

export interface ReconciliationGarageWorkbookData {
  batchId: string;
  rows: ReconciliationGarageSheetRow[];
  /** Dòng hóa đơn đã gắn cho sheet Hóa đơn. */
  invoiceRows?: ReconciliationGarageInvoiceSheetRow[];
  /** Sáu sheet đối soát đặt đầu file; hai sheet cũ khi đó chỉ để tham khảo. */
  work: WorkWorkbookData;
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
/** Hàng 1–2 tổng, hàng 3 nhãn vùng, hàng 4 tiêu đề, hàng 5 dòng ví dụ; dữ liệu từ hàng 6. */
export const RECONCILIATION_GARAGE_ZONE_ROW = 3;
export const RECONCILIATION_GARAGE_HEADER_ROW = 4;
export const RECONCILIATION_GARAGE_FIRST_DATA_ROW = 6;
export const RECONCILIATION_GARAGE_FILL_ZONE_LABEL =
  'THAM KHẢO: điền ở sheet Đối soát, sheet này không dùng nữa';
export const RECONCILIATION_GARAGE_VIEW_ZONE_LABEL =
  'THAM KHẢO: thông tin phiếu dịch vụ';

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
    `'${RECONCILIATION_GARAGE_LIST_SHEET}'!$${column}$1:$${column}$${last}`,
    name,
  );
}

function addLists(wb: ExcelJS.Workbook): void {
  const ws = wb.addWorksheet(RECONCILIATION_GARAGE_LIST_SHEET, {
    state: 'hidden',
  });
  addList(
    wb,
    ws,
    'A',
    'loai',
    Object.values(RECONCILIATION_GARAGE_TYPE_LABELS),
  );
  addList(
    wb,
    ws,
    'B',
    'ben_tra',
    Object.values(RECONCILIATION_GARAGE_PAYER_LABELS),
  );
  addList(wb, ws, 'C', 'phuong_thuc', GARAGE_PAYMENT_METHODS);
  addList(wb, ws, 'D', 'noi_dung_thu', GARAGE_RECEIPT_CONTENTS);
  addList(wb, ws, 'E', 'noi_dung_chi', GARAGE_PAYMENT_CONTENTS);
  addList(
    wb,
    ws,
    'F',
    'trang_thai',
    Object.values(RECONCILIATION_GARAGE_STATUS_LABELS),
  );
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
export function reconciliationGarageValidation(
  key: ReconciliationGarageColumnKey | string,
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
      const payment = RECONCILIATION_GARAGE_TYPE_LABELS.PAYMENT;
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

const solid = (argb: string): ExcelJS.Fill => ({
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb },
});

const COLUMNS = RECONCILIATION_GARAGE_SHEET_COLUMNS;
const FILL_COLUMNS = COLUMNS.filter((c) => c.zone === 'fill');
const columnNo = (key: string) => COLUMNS.findIndex((c) => c.key === key) + 1;
const ZONE = RECONCILIATION_GARAGE_ZONE_COLORS;
const VIEW_NOTE = 'Chỉ xem, sửa ô này không có tác dụng (hệ thống không đọc).';

/** Hàng 3: dải nhãn hai vùng, mỗi vùng một ô gộp. */
function addZoneBand(ws: ExcelJS.Worksheet): void {
  const lastFill = FILL_COLUMNS.length;
  const band = ws.getRow(RECONCILIATION_GARAGE_ZONE_ROW);
  band.height = 20;
  const zones = [
    {
      from: 1,
      to: lastFill,
      text: RECONCILIATION_GARAGE_FILL_ZONE_LABEL,
      color: ZONE.fillBand,
    },
    {
      from: lastFill + 1,
      to: COLUMNS.length,
      text: RECONCILIATION_GARAGE_VIEW_ZONE_LABEL,
      color: ZONE.viewBand,
    },
  ];
  for (const z of zones) {
    ws.mergeCells(
      RECONCILIATION_GARAGE_ZONE_ROW,
      z.from,
      RECONCILIATION_GARAGE_ZONE_ROW,
      z.to,
    );
    const cell = band.getCell(z.from);
    cell.value = z.text;
    cell.fill = solid(z.color);
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  }
}

/**
 * Tiêu đề: cột bắt buộc có `(*)`, ghi chú từng cột (cột xem ghi "Chỉ xem"), vùng điền nền hổ phách
 * (cả dòng SUM/SUBTOTAL), viền dày ở mép trái vùng xem.
 */
function styleZones(ws: ExcelJS.Worksheet, lastRow: number): void {
  const header = ws.getRow(RECONCILIATION_GARAGE_HEADER_ROW);
  COLUMNS.forEach((c, i) => {
    const cell = header.getCell(i + 1);
    if (c.zone === 'view') {
      cell.note = VIEW_NOTE;
      return;
    }
    const note = (RECONCILIATION_GARAGE_COLUMN_NOTES as Record<string, string>)[
      c.key
    ];
    if (note) cell.note = note;
    cell.fill = solid(ZONE.fillHeader);
    ws.getRow(1).getCell(i + 1).fill = solid(ZONE.fillSummary);
    ws.getRow(2).getCell(i + 1).fill = solid(ZONE.fillSummary);
  });
  const firstView = FILL_COLUMNS.length + 1;
  for (let row = 1; row <= lastRow; row++) {
    const cell = ws.getRow(row).getCell(firstView);
    cell.border = {
      ...cell.border,
      left: { style: 'medium', color: { argb: ZONE.divider } },
    };
  }
}

/** Dòng PDV: vùng điền in đậm nền xám, vùng xem theo "Chi tiết trong kỳ" (công thức, định dạng), chữ xám đậm. */
function writeCaseRow(
  ws: ExcelJS.Worksheet,
  rowNo: number,
  data: ReconciliationGarageSheetRow,
  letter: (key: string) => string,
): void {
  const row = ws.getRow(rowNo);
  const pnl = data as unknown as PeriodCasePnlRow;
  const values = casePnlCellValues(pnl, rowNo, letter);
  for (const key of RECONCILIATION_GARAGE_PNL_KEYS) {
    row.getCell(columnNo(key)).value = values[key] ?? null;
  }
  styleCasePnlCells(
    row,
    COLUMNS,
    pnl.marginRate,
    RECONCILIATION_GARAGE_PNL_KEYS,
  );
  for (const key of RECONCILIATION_GARAGE_PNL_KEYS) {
    if (key === 'marginRate') continue;
    const cell = row.getCell(columnNo(key));
    cell.font = { ...cell.font, color: { argb: ZONE.viewText } };
  }
  FILL_COLUMNS.forEach((c) => {
    const cell = row.getCell(columnNo(c.key));
    cell.fill = LOCKED_FILL;
    cell.font = { bold: true };
  });
}

/** Dòng phiếu, dòng trống và vùng trống cuối file: dropdown; ô khóa (Mã PDV, Mã phiếu) nền xám trong phạm vi file. */
function decorateInputRow(
  ws: ExcelJS.Worksheet,
  rowNo: number,
  inFile: boolean,
): void {
  for (const c of FILL_COLUMNS) {
    const cell = ws.getRow(rowNo).getCell(columnNo(c.key));
    if (c.style?.numFmt) cell.numFmt = c.style.numFmt;
    if (inFile && c.locked && c.key !== 'stt') cell.fill = LOCKED_FILL;
    const validation = reconciliationGarageValidation(c.key, rowNo);
    if (validation) cell.dataValidation = validation;
  }
}

/** Dòng ví dụ ngay dưới tiêu đề: nền vàng nhạt, chữ nghiêng, chỉ ở vùng điền. */
function writeExampleRow(ws: ExcelJS.Worksheet): void {
  const row = ws.getRow(RECONCILIATION_GARAGE_FIRST_DATA_ROW - 1);
  for (const c of FILL_COLUMNS) {
    const cell = row.getCell(columnNo(c.key));
    cell.value = RECONCILIATION_GARAGE_EXAMPLE_ROW[c.key] ?? null;
    if (c.style?.numFmt) cell.numFmt = c.style.numFmt;
    cell.fill = EXAMPLE_FILL;
    cell.font = { italic: true, color: { argb: 'FF7A6A2E' } };
  }
}

/**
 * Sheet `Đối chiếu` theo layout "Chi tiết trong kỳ": dòng 1 SUM, dòng 2 SUBTOTAL, dòng 3 nhãn vùng,
 * dòng 4 tiêu đề, dòng 5 ví dụ, dữ liệu từ dòng 6. Dòng phiếu và dòng trống là cấp 2 dưới dòng PDV.
 */
function buildReconSheet(
  wb: ExcelJS.Workbook,
  rows: ReconciliationGarageSheetRow[],
): void {
  const ws = wb.addWorksheet(RECONCILIATION_GARAGE_SHEET);
  initSheetStructure(ws, COLUMNS);
  writeExampleRow(ws);
  const letter = casePnlColumnLetter(COLUMNS);
  const sums = createCasePnlSums();
  rows.forEach((data, i) => {
    const rowNo = RECONCILIATION_GARAGE_FIRST_DATA_ROW + i;
    const row = ws.getRow(rowNo);
    for (const c of FILL_COLUMNS) {
      const value = data[c.key];
      if (value !== undefined && value !== null && value !== '') {
        row.getCell(columnNo(c.key)).value = value;
      }
    }
    if (isReconciliationGarageCaseRowKey(data.rowKey)) {
      addCasePnlSums(sums, data as unknown as PeriodCasePnlRow);
      writeCaseRow(ws, rowNo, data, letter);
      row.getCell(columnNo('linkedInvoices')).value =
        data.linkedInvoices ?? null;
    } else {
      row.outlineLevel = 1;
      decorateInputRow(ws, rowNo, true);
    }
  });
  const filled = RECONCILIATION_GARAGE_FIRST_DATA_ROW + rows.length - 1;
  const headerCols = COLUMNS.map((c) =>
    (RECONCILIATION_GARAGE_REQUIRED_KEYS as readonly string[]).includes(c.key)
      ? { ...c, header: `${c.header}${RECONCILIATION_GARAGE_REQUIRED_MARK}` }
      : c,
  );
  applyCasePnlSheetLayout(ws, headerCols, columnNo('caseCode'), sums);
  for (
    let r = filled + 1;
    r <= filled + RECONCILIATION_GARAGE_SPARE_ROWS;
    r++
  ) {
    decorateInputRow(ws, r, false);
  }
  addZoneBand(ws);
  styleZones(ws, Math.max(filled, RECONCILIATION_GARAGE_FIRST_DATA_ROW));
  ws.getColumn(columnNo('rowKey')).hidden = true;
  ws.properties.outlineLevelRow = 1;
  ws.properties.outlineProperties = { summaryBelow: false, summaryRight: true };
  ws.views = [
    {
      state: 'frozen',
      xSplit: columnNo('caseCode'),
      ySplit: RECONCILIATION_GARAGE_HEADER_ROW,
    },
  ];
}

/** Hai sheet cũ giữ tên và nội dung để đối chiếu, khóa không cho sửa. */
async function lockReferenceSheets(wb: ExcelJS.Workbook): Promise<void> {
  for (const name of [
    RECONCILIATION_GARAGE_SHEET,
    RECONCILIATION_GARAGE_INVOICE_SHEET,
  ]) {
    const ws = wb.getWorksheet(name)!;
    ws.properties.tabColor = { argb: 'FF94A3B8' };
    await ws.protect('', {
      selectLockedCells: true,
      selectUnlockedCells: true,
      formatColumns: true,
      formatRows: true,
      autoFilter: true,
    });
  }
}

/**
 * File đối soát PDV: sáu sheet đối soát (`Đối soát`, `Thông tin phiếu`, `Thu chi`, `HĐ đầu ra`, `HĐ đầu vào`,
 * `Sao kê`) rồi hai sheet cũ chỉ để tham khảo: sheet `Đối chiếu` (vùng điền ở đầu, vùng xem theo "Chi tiết trong kỳ"),
 * sheet `Hóa đơn`, danh mục ẩn, mã lô ở sheet veryHidden.
 */
export async function buildReconciliationGarageWorkbook(
  data: ReconciliationGarageWorkbookData,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ERP';
  addReconciliationGarageWorkSheets(wb, data.work);
  buildReconSheet(wb, data.rows);
  addLists(wb);
  wb
    .addWorksheet(RECONCILIATION_GARAGE_META_SHEET, { state: 'veryHidden' })
    .getCell('A1').value = data.batchId;
  addReconciliationGarageInvoiceSheet(wb, data.invoiceRows ?? []);
  await lockReferenceSheets(wb);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
