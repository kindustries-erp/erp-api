import type {
  SpreadsheetBorderLineStyle,
  SpreadsheetCellAlign,
  SpreadsheetCellFormat,
  SpreadsheetCellVerticalAlign,
} from '../enums/spreadsheet-style.enum';
import type { SpreadsheetPivot } from './spreadsheet-pivot.types';

export interface SpreadsheetBorderEdge {
  style: SpreadsheetBorderLineStyle;
  color?: string;
}

export interface SpreadsheetCellBorder {
  top?: SpreadsheetBorderEdge;
  right?: SpreadsheetBorderEdge;
  bottom?: SpreadsheetBorderEdge;
  left?: SpreadsheetBorderEdge;
}

export interface SpreadsheetCellStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  fontSize?: number;
  color?: string;
  bg?: string;
  align?: SpreadsheetCellAlign;
  verticalAlign?: SpreadsheetCellVerticalAlign;
  wrap?: boolean;
  indent?: number;
  format?: SpreadsheetCellFormat;
  decimalPlaces?: number;
  border?: SpreadsheetCellBorder;
}

export interface SpreadsheetCellData {
  raw: string;
  style?: SpreadsheetCellStyle;
  /** Ghi chú (text thuần) của ô. */
  note?: string;
}

/** Vùng gộp ô: ô trên-trái (0-based) và số dòng/cột phủ. */
export interface SpreadsheetMerge {
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
}

export interface SpreadsheetSheetData {
  id: string;
  name: string;
  rowCount: number;
  colCount: number;
  colWidths?: Record<string, number>;
  rowHeights?: Record<string, number>;
  freezeRow?: number;
  /** Số cột cố định bên trái (0 = không cố định). */
  freezeCol?: number;
  filterRow?: number | null;
  /** Dòng cuối của vùng lọc (0-based); null = đến hết bảng. */
  filterRowEnd?: number | null;
  /** Cột đầu và cuối của vùng lọc (0-based); null = mọi cột. */
  filterColRange?: [number, number] | null;
  columnFilters?: Record<string, string[]>;
  hiddenRows?: number[];
  hiddenCols?: number[];
  merges?: SpreadsheetMerge[];
  /** Sheet pivot: cấu hình; `cells` là kết quả web đã dựng. */
  pivot?: SpreadsheetPivot;
  cells: Record<string, SpreadsheetCellData>;
}
