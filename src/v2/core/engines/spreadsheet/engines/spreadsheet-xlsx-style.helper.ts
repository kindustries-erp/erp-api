import type * as ExcelJS from 'exceljs';
import {
  SpreadsheetBorderLineStyle,
  SpreadsheetCellFormat,
} from '../enums/spreadsheet-style.enum';
import type {
  SpreadsheetBorderEdge,
  SpreadsheetCellStyle,
} from '../types/spreadsheet-sheet.types';

const DEFAULT_BORDER_ARGB = 'FF1F2937';

/** `#RRGGBB` / `#AARRGGBB` → ARGB của ExcelJS; màu không hợp lệ trả `undefined`. */
export function toArgb(hex?: string): string | undefined {
  if (!hex) return undefined;
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) return `FF${clean.toUpperCase()}`;
  if (/^[0-9a-fA-F]{8}$/.test(clean)) return clean.toUpperCase();
  return undefined;
}

export function resolveNumFmt(
  style?: SpreadsheetCellStyle,
): string | undefined {
  if (!style?.format || style.format === SpreadsheetCellFormat.GENERAL) {
    return undefined;
  }
  const decimals = Math.max(0, Math.min(10, style.decimalPlaces ?? 2));
  const decSuffix = decimals > 0 ? `.${'0'.repeat(decimals)}` : '';
  switch (style.format) {
    case SpreadsheetCellFormat.NUMBER:
      return style.decimalPlaces !== undefined
        ? `#,##0${decSuffix}`
        : '#,##0.##';
    case SpreadsheetCellFormat.CURRENCY_VND:
      return '#,##0" ₫"';
    case SpreadsheetCellFormat.PERCENT:
      return `0${decSuffix}%`;
    case SpreadsheetCellFormat.DATE:
      return 'dd/mm/yyyy';
    default:
      return undefined;
  }
}

function toExcelBorderEdge(
  edge?: SpreadsheetBorderEdge,
): Partial<ExcelJS.Border> | undefined {
  if (!edge) return undefined;
  return {
    style: edge.style === SpreadsheetBorderLineStyle.MEDIUM ? 'medium' : 'thin',
    color: { argb: toArgb(edge.color) ?? DEFAULT_BORDER_ARGB },
  };
}

function applyFont(cell: ExcelJS.Cell, style: SpreadsheetCellStyle): void {
  const fontColor = toArgb(style.color);
  const hasFont =
    style.bold ||
    style.italic ||
    style.underline ||
    style.strike ||
    style.fontSize ||
    fontColor;
  if (!hasFont) return;
  cell.font = {
    bold: style.bold,
    italic: style.italic,
    underline: style.underline,
    strike: style.strike,
    size: style.fontSize,
    color: fontColor ? { argb: fontColor } : undefined,
  };
}

function applyBorder(cell: ExcelJS.Cell, style: SpreadsheetCellStyle): void {
  if (!style.border) return;
  const border: Partial<ExcelJS.Borders> = {};
  const edges = ['top', 'right', 'bottom', 'left'] as const;
  for (const side of edges) {
    const edge = toExcelBorderEdge(style.border[side]);
    if (edge) border[side] = edge;
  }
  if (Object.keys(border).length > 0) cell.border = border;
}

/** Áp style ô của bảng tính lên ô ExcelJS (font, nền, căn lề, định dạng số, viền). */
export function applySpreadsheetCellStyle(
  cell: ExcelJS.Cell,
  style?: SpreadsheetCellStyle,
): void {
  if (!style) return;
  applyFont(cell, style);

  const fillArgb = toArgb(style.bg);
  if (fillArgb) {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: fillArgb },
    };
  }

  if (
    style.align ||
    style.verticalAlign ||
    style.wrap !== undefined ||
    style.indent
  ) {
    cell.alignment = {
      horizontal: style.align,
      vertical: style.verticalAlign,
      wrapText: style.wrap,
      ...(style.indent ? { indent: style.indent } : {}),
    };
  }

  const numFmt = resolveNumFmt(style);
  if (numFmt) cell.numFmt = numFmt;

  applyBorder(cell, style);
}
