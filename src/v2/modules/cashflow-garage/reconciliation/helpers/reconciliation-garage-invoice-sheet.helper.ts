import * as ExcelJS from 'exceljs';

import { normalizeCellValue } from '@/v2/core/engines/xlsx';

import {
  RECONCILIATION_GARAGE_EXAMPLE_KEY,
  reconciliationGarageHeaderText,
} from './reconciliation-garage-guide';

export const RECONCILIATION_GARAGE_INVOICE_SHEET = 'Hóa đơn';

/** Cột sheet Hóa đơn của file cũ: một dòng là một hóa đơn gắn với một PDV. */
export const RECONCILIATION_GARAGE_INVOICE_COLUMNS = [
  { key: 'caseCode', header: 'Mã PDV' },
  { key: 'direction', header: 'Chiều' },
  { key: 'serialNo', header: 'Ký hiệu' },
  { key: 'invoiceNo', header: 'Số HĐ' },
  { key: 'sellerTaxCode', header: 'MST người bán' },
  { key: 'note', header: 'Ghi chú' },
  { key: 'rowKey', header: 'Khóa dòng' },
] as const;

export type ReconciliationGarageInvoiceColumnKey =
  (typeof RECONCILIATION_GARAGE_INVOICE_COLUMNS)[number]['key'];
export interface ReconciliationGarageInvoiceParsedRow {
  rowNumber: number;
  cells: Partial<Record<ReconciliationGarageInvoiceColumnKey, string>>;
}

const text = (cell: ExcelJS.Cell): string | null => {
  const value = normalizeCellValue(cell.value);
  if (value === null || value instanceof Date) return null;
  const s = String(value).trim();
  return s || null;
};

/**
 * Đọc sheet Hóa đơn. Không có sheet (file xuất trước khi có tính năng) thì trả `null`.
 * Thiếu cột thì cũng coi như không có sheet, không chặn phần thu chi.
 */
export function readReconciliationGarageInvoiceSheet(
  wb: ExcelJS.Workbook,
): ReconciliationGarageInvoiceParsedRow[] | null {
  const ws = wb.getWorksheet(RECONCILIATION_GARAGE_INVOICE_SHEET);
  if (!ws) return null;
  const columns = new Map<number, ReconciliationGarageInvoiceColumnKey>();
  ws.getRow(1).eachCell((cell, index) => {
    const name = reconciliationGarageHeaderText(String(text(cell) ?? ''));
    const column = RECONCILIATION_GARAGE_INVOICE_COLUMNS.find(
      (c) => c.header === name,
    );
    if (column) columns.set(index, column.key);
  });
  if (columns.size !== RECONCILIATION_GARAGE_INVOICE_COLUMNS.length)
    return null;
  const rows: ReconciliationGarageInvoiceParsedRow[] = [];
  ws.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const cells: ReconciliationGarageInvoiceParsedRow['cells'] = {};
    columns.forEach((key, index) => {
      const value = text(row.getCell(index));
      if (value !== null) cells[key] = value;
    });
    if (cells.rowKey?.toUpperCase() === RECONCILIATION_GARAGE_EXAMPLE_KEY)
      return;
    if (Object.keys(cells).length) rows.push({ rowNumber, cells });
  });
  return rows;
}
