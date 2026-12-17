import type * as ExcelJS from 'exceljs';
import type { CaseStatus } from '../entities/case-garage.enums';
import { FIRST_DATA_ROW, type ExcelColumn, solid } from './excel-table';

const font = (argb: string): Partial<ExcelJS.Font> => ({
  name: 'Calibri',
  size: 10,
  bold: true,
  color: { argb },
});

const paint = (cell: ExcelJS.Cell, fill: string, color: string): void => {
  cell.fill = solid(fill);
  cell.font = font(color);
};

/** Dải màu biên lãi: [ngưỡng trên (%), nền, chữ]. */
const MARGIN_BANDS: [number, string, string][] = [
  [0, 'FFFECACA', 'FF991B1B'],
  [20, 'FFFED7AA', 'FF9A3412'],
  [40, 'FFBAE6FD', 'FF0369A1'],
  [60, 'FFBBF7D0', 'FF15803D'],
  [80, 'FF99F6E4', 'FF0F766E'],
  [Infinity, 'FFE9D5FF', 'FF6B21A8'],
];

export function styleMarginCell(cell: ExcelJS.Cell, percent: number): void {
  const [, fill, color] =
    MARGIN_BANDS.find(([limit]) => percent < limit) ??
    MARGIN_BANDS[MARGIN_BANDS.length - 1];
  paint(cell, fill, color);
}

const STATUS_COLORS: Partial<Record<CaseStatus | string, [string, string]>> = {
  COMPLETED: ['FFECFDF5', 'FF065F46'],
  CANCELLED: ['FFFEE2E2', 'FF991B1B'],
};
const STATUS_OPEN: [string, string] = ['FFFEF3C7', 'FF92400E'];

export function styleStatusCell(cell: ExcelJS.Cell, status: CaseStatus): void {
  const [fill, color] = STATUS_COLORS[status] ?? STATUS_OPEN;
  paint(cell, fill, color);
}

export interface ColumnGroup {
  header: string;
  summary: string;
  body: string;
  keys: string[];
}

export const GROUP_PALETTE = {
  receivable: { header: 'FF047857', summary: 'FFD1FAE5', body: 'FFECFDF5' },
  payable: { header: 'FFBE123C', summary: 'FFFFE4E6', body: 'FFFFF1F2' },
  profit: { header: 'FF6D28D9', summary: 'FFEDE9FE', body: 'FFF5F3FF' },
  /** Tiền dự kiến, tách khỏi cột thực tế. */
  forecast: { header: 'FFB45309', summary: 'FFFEF3C7', body: 'FFFFFBEB' },
} as const;

/** Tô theo nhóm cột. Ô thân đã có nền (biên lãi, trạng thái) giữ nguyên; cột không xuất thì bỏ qua. */
export function paintColumnGroups<T>(
  sheet: ExcelJS.Worksheet,
  columns: ExcelColumn<T>[],
  groups: ColumnGroup[],
): void {
  for (const group of groups) {
    for (const key of group.keys) {
      const col = columns.findIndex((c) => c.key === key) + 1;
      if (col === 0) continue;
      sheet.getRow(4).getCell(col).fill = solid(group.header);
      sheet.getRow(1).getCell(col).fill = solid(group.summary);
      sheet.getRow(2).getCell(col).fill = solid(group.summary);
      for (let row = FIRST_DATA_ROW; row <= sheet.rowCount; row++) {
        const cell = sheet.getRow(row).getCell(col);
        const current = cell.fill as ExcelJS.FillPattern | undefined;
        if (!current || current.pattern === 'none') {
          cell.fill = solid(group.body);
        }
      }
    }
  }
}
