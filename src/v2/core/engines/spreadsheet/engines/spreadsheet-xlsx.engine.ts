import * as ExcelJS from 'exceljs';

import { SpreadsheetExportFormat } from '../enums/spreadsheet-style.enum';
import type {
  SpreadsheetCellData,
  SpreadsheetSheetData,
} from '../types/spreadsheet-sheet.types';
import {
  applyActiveCellHighlight,
  attachHighlightMacro,
} from './spreadsheet-xlsm.helper';
import { writeColumnFilters } from './spreadsheet-xlsx-filter.helper';
import { applySpreadsheetCellStyle } from './spreadsheet-xlsx-style.helper';

const FORBIDDEN_SHEET_CHARS = /[\\/?*[\]:]/g;
const CELL_REF_RE = /^([A-Z]+)(\d+)$/;
const MAX_SHEET_NAME = 31;

const EMPTY_SHEET: SpreadsheetSheetData = {
  id: 'sheet-1',
  name: 'Sheet1',
  rowCount: 50,
  colCount: 20,
  cells: {},
};

export function colLettersToIndex(letters: string): number {
  let col = 0;
  for (let i = 0; i < letters.length; i += 1) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return col;
}

/** Tên sheet hợp lệ cho Excel (≤31 ký tự, bỏ ký tự cấm, không trùng không phân biệt hoa thường). */
export function sanitizeSpreadsheetSheetName(
  name: string,
  usedNames: Set<string>,
): string {
  const base =
    (name || 'Sheet')
      .replace(FORBIDDEN_SHEET_CHARS, '_')
      .trim()
      .slice(0, MAX_SHEET_NAME) || 'Sheet';
  let candidate = base;
  let counter = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    const suffix = `_${counter}`;
    candidate = `${base.slice(0, MAX_SHEET_NAME - suffix.length)}${suffix}`;
    counter += 1;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

/** `=` là công thức, `'` giữ nguyên chuỗi, số dạng chuẩn thành number. */
export function resolveSpreadsheetCellValue(raw: string): ExcelJS.CellValue {
  if (raw.startsWith('=')) {
    const formula = raw.slice(1).trim();
    return formula ? { formula } : '';
  }
  if (raw.startsWith("'")) return raw.slice(1);
  const trimmed = raw.trim();
  if (trimmed !== '' && /^-?\d+(\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    if (Number.isFinite(num)) return num;
  }
  return raw;
}

function applySheetLayout(
  ws: ExcelJS.Worksheet,
  sheet: SpreadsheetSheetData,
): void {
  const ySplit = sheet.freezeRow && sheet.freezeRow > 0 ? sheet.freezeRow : 0;
  const xSplit = sheet.freezeCol && sheet.freezeCol > 0 ? sheet.freezeCol : 0;
  if (ySplit || xSplit) {
    ws.views = [{ state: 'frozen', xSplit, ySplit }];
  }
  for (const [colKey, px] of Object.entries(sheet.colWidths ?? {})) {
    const colIdx = Number(colKey) + 1;
    if (Number.isFinite(colIdx) && colIdx >= 1 && px > 0) {
      ws.getColumn(colIdx).width = Math.max(4, Math.round(px / 7.5));
    }
  }
}

function writeSheetCells(
  ws: ExcelJS.Worksheet,
  sheet: SpreadsheetSheetData,
): { maxRow: number; maxCol: number } {
  let maxRow = 1;
  let maxCol = 1;
  const entries = Object.entries(sheet.cells ?? {}) as [
    string,
    SpreadsheetCellData,
  ][];
  for (const [addr, cellData] of entries) {
    if (!cellData) continue;
    const upper = addr.toUpperCase();
    const match = CELL_REF_RE.exec(upper);
    if (match) {
      maxCol = Math.max(maxCol, colLettersToIndex(match[1]));
      maxRow = Math.max(maxRow, Number(match[2]));
    }
    const cell = ws.getCell(upper);
    if (cellData.raw !== undefined && cellData.raw !== '') {
      cell.value = resolveSpreadsheetCellValue(cellData.raw);
    }
    applySpreadsheetCellStyle(cell, cellData.style);
    if (cellData.note) cell.note = cellData.note;
  }
  return { maxRow, maxCol };
}

/** Dòng/cột ẩn tay và vùng gộp ô. */
function applySheetStructure(
  ws: ExcelJS.Worksheet,
  sheet: SpreadsheetSheetData,
): void {
  for (const row of sheet.hiddenRows ?? []) {
    if (!Number.isInteger(row) || row < 0) continue;
    const xlsxRow = ws.getRow(row + 1);
    // ExcelJS bỏ dòng không có ô khi ghi file; tạo ô rỗng để giữ cờ ẩn.
    xlsxRow.getCell(1);
    xlsxRow.hidden = true;
  }
  for (const col of sheet.hiddenCols ?? []) {
    if (Number.isInteger(col) && col >= 0) {
      ws.getColumn(col + 1).hidden = true;
    }
  }
  for (const m of sheet.merges ?? []) {
    if (m.rowSpan < 1 || m.colSpan < 1) continue;
    if (m.rowSpan === 1 && m.colSpan === 1) continue;
    try {
      ws.mergeCells(m.row + 1, m.col + 1, m.row + m.rowSpan, m.col + m.colSpan);
    } catch {
      /* vùng gộp chồng nhau: bỏ qua vùng sau */
    }
  }
}

/**
 * Dựng file Excel từ dữ liệu sheet (giá trị, công thức, style, freeze, điều kiện lọc).
 * `.xlsm` thêm tô hàng, cột đang chọn và macro vẽ lại màn hình khi đổi ô.
 */
export async function buildSpreadsheetWorkbookBuffer(
  sheets: SpreadsheetSheetData[],
  creator = 'ERP Spreadsheet',
  format = SpreadsheetExportFormat.XLSX,
): Promise<Buffer> {
  const macro = format === SpreadsheetExportFormat.XLSM;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = creator;
  workbook.created = new Date();
  // File chỉ có công thức, chưa có kết quả: bảo Excel tính ngay khi mở.
  workbook.calcProperties.fullCalcOnLoad = true;

  const usedNames = new Set<string>();
  const safeSheets = sheets.length > 0 ? sheets : [EMPTY_SHEET];

  for (const sheet of safeSheets) {
    const ws = workbook.addWorksheet(
      sanitizeSpreadsheetSheetName(sheet.name, usedNames),
    );
    applySheetLayout(ws, sheet);
    const { maxRow, maxCol } = writeSheetCells(ws, sheet);
    applySheetStructure(ws, sheet);
    if (macro) applyActiveCellHighlight(ws, maxRow, maxCol);

    if (sheet.filterRow !== undefined && sheet.filterRow !== null) {
      const filterRowOneBased = sheet.filterRow + 1;
      const [firstCol, lastCol] = sheet.filterColRange ?? [];
      ws.autoFilter = {
        from: { row: filterRowOneBased, column: (firstCol ?? 0) + 1 },
        to: {
          row: Math.max(
            filterRowOneBased,
            typeof sheet.filterRowEnd === 'number'
              ? sheet.filterRowEnd + 1
              : maxRow,
          ),
          column: Math.max(
            1,
            lastCol === undefined ? sheet.colCount || maxCol : lastCol + 1,
          ),
        },
      };
    }
  }

  const filtered = await writeColumnFilters(
    Buffer.from(await workbook.xlsx.writeBuffer()),
    safeSheets,
  );
  return macro ? attachHighlightMacro(filtered) : filtered;
}
