import * as ExcelJS from 'exceljs';

import { normalizeCellValue } from '@/v2/core/engines/xlsx';

import { squashText } from './garage-recon-snapshot.helper';
import {
  GARAGE_RECON_EXAMPLE_KEY,
  GARAGE_RECON_REQUIRED_MARK,
  garageReconHeaderText,
} from './garage-recon-guide';
import type {
  GarageReconCaseInfo,
  GarageReconInvoiceLinkRow,
  GarageReconInvoiceSnapshotRow,
  GarageReconInvoiceTexts,
} from './garage-recon.types';

export const GARAGE_RECON_INVOICE_SHEET = 'Hóa đơn';
/** Dòng trống cuối sheet Hóa đơn để thêm liên kết. */
export const GARAGE_RECON_INVOICE_SPARE_ROWS = 300;
export const GARAGE_RECON_DIRECTION_LABELS = { OUT: 'Ra', IN: 'Vào' } as const;

const LOCKED = 'Cột khóa của dòng hóa đơn đã gắn. Không sửa.';

/** Cột sheet Hóa đơn: một dòng là một hóa đơn gắn với một PDV. */
export const GARAGE_RECON_INVOICE_COLUMNS = [
  {
    key: 'caseCode',
    header: 'Mã PDV',
    width: 18,
    required: true,
    note: 'Bắt buộc. Mã phiếu dịch vụ có trong sheet Đối chiếu.',
  },
  {
    key: 'direction',
    header: 'Chiều',
    width: 8,
    required: false,
    note: '"Ra" (hóa đơn bán ra, mặc định khi bỏ trống) hoặc "Vào" (hóa đơn mua vào).',
  },
  {
    key: 'serialNo',
    header: 'Ký hiệu',
    width: 14,
    required: true,
    note: 'Bắt buộc. Ký hiệu hóa đơn, ví dụ 1C26TAA.',
  },
  {
    key: 'invoiceNo',
    header: 'Số HĐ',
    width: 14,
    required: true,
    note: 'Bắt buộc. Số hóa đơn; số 0 đứng đầu có hay không đều được.',
  },
  {
    key: 'sellerTaxCode',
    header: 'MST người bán',
    width: 16,
    required: false,
    note: 'Bắt buộc với hóa đơn "Vào" (nhiều người bán có thể trùng ký hiệu và số). Hóa đơn "Ra" để trống.',
  },
  {
    key: 'note',
    header: 'Ghi chú',
    width: 32,
    required: false,
    note: 'Không bắt buộc. Ghi chú của liên kết.',
  },
  {
    key: 'rowKey',
    header: 'Khóa dòng',
    width: 8,
    required: false,
    note: 'Cột ẩn, hệ thống dùng để khớp dòng. Không sửa.',
  },
] as const;

export type GarageReconInvoiceColumnKey =
  (typeof GARAGE_RECON_INVOICE_COLUMNS)[number]['key'];
export type GarageReconInvoiceSheetRow = Partial<
  Record<GarageReconInvoiceColumnKey, string | number | null>
>;
export interface GarageReconInvoiceParsedRow {
  rowNumber: number;
  cells: Partial<Record<GarageReconInvoiceColumnKey, string>>;
}

const EXAMPLE: GarageReconInvoiceSheetRow = {
  caseCode: 'GR-PDV-VÍ DỤ',
  direction: GARAGE_RECON_DIRECTION_LABELS.OUT,
  serialNo: '1C26TAA',
  invoiceNo: '123',
  sellerTaxCode: '',
  note: 'Dòng ví dụ, hệ thống bỏ qua khi đọc file',
  rowKey: GARAGE_RECON_EXAMPLE_KEY,
};
const FIRST_DATA_ROW = 3;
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

export function invoiceTexts(
  link: GarageReconInvoiceLinkRow,
): GarageReconInvoiceTexts {
  return {
    direction: GARAGE_RECON_DIRECTION_LABELS[link.linkType],
    serialNo: squashText(link.serialNo),
    invoiceNo: squashText(link.invoiceNo),
    sellerTaxCode: squashText(link.sellerTaxCode),
  };
}

/** Ảnh chụp + dòng sheet: mỗi hóa đơn đang gắn là một dòng khóa. */
export function buildGarageReconInvoiceSnapshot(
  cases: GarageReconCaseInfo[],
  links: GarageReconInvoiceLinkRow[],
): {
  invoices: GarageReconInvoiceSnapshotRow[];
  sheet: GarageReconInvoiceSheetRow[];
} {
  const invoices: GarageReconInvoiceSnapshotRow[] = [];
  const sheet: GarageReconInvoiceSheetRow[] = [];
  for (const c of cases) {
    const own = links
      .filter((l) => l.caseId === c.id)
      .sort((a, b) =>
        `${a.serialNo}${a.invoiceNo}`.localeCompare(
          `${b.serialNo}${b.invoiceNo}`,
        ),
      );
    for (const link of own) {
      const key = invoices.length + 1;
      const texts = invoiceTexts(link);
      invoices.push({
        key,
        caseId: c.id,
        linkId: link.linkId,
        invoiceId: link.invoiceId,
        texts,
      });
      sheet.push({ caseCode: c.code, ...texts, rowKey: key });
    }
  }
  return { invoices, sheet };
}

const letter = (i: number) => String.fromCharCode(65 + i);

/** Thêm sheet Hóa đơn: tiêu đề có `(*)` và ghi chú, hàng 2 ví dụ được cố định, dòng đã gắn tô xám. */
export function addGarageReconInvoiceSheet(
  wb: ExcelJS.Workbook,
  rows: GarageReconInvoiceSheetRow[],
): void {
  const ws = wb.addWorksheet(GARAGE_RECON_INVOICE_SHEET);
  ws.columns = GARAGE_RECON_INVOICE_COLUMNS.map((c) => ({
    key: c.key,
    width: c.width,
    header: c.required ? `${c.header}${GARAGE_RECON_REQUIRED_MARK}` : c.header,
  }));
  const header = ws.getRow(1);
  header.font = { bold: true };
  GARAGE_RECON_INVOICE_COLUMNS.forEach(
    (c, i) => (header.getCell(i + 1).note = c.note),
  );
  ws.addRow(EXAMPLE);
  rows.forEach((r) => ws.addRow(r));
  const width = GARAGE_RECON_INVOICE_COLUMNS.length;
  for (let c = 1; c <= width; c++) {
    const cell = ws.getRow(2).getCell(c);
    cell.fill = EXAMPLE_FILL;
    cell.font = { italic: true, color: { argb: 'FF7A6A2E' } };
  }
  const filled = rows.length + FIRST_DATA_ROW - 1;
  for (let r = FIRST_DATA_ROW; r <= filled; r++) {
    for (let c = 1; c <= width; c++) ws.getRow(r).getCell(c).fill = LOCKED_FILL;
  }
  const dir = letter(
    GARAGE_RECON_INVOICE_COLUMNS.findIndex((c) => c.key === 'direction'),
  );
  const labels = Object.values(GARAGE_RECON_DIRECTION_LABELS).join(',');
  for (let r = 2; r <= filled + GARAGE_RECON_INVOICE_SPARE_ROWS; r++) {
    ws.getCell(`${dir}${r}`).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: [`"${labels}"`],
      showErrorMessage: true,
      errorTitle: 'Giá trị không hợp lệ',
      error: 'Chọn Ra hoặc Vào',
    };
  }
  // Ô dạng chữ để Excel không bỏ số 0 đầu của số HĐ, MST.
  ['serialNo', 'invoiceNo', 'sellerTaxCode'].forEach(
    (key) => (ws.getColumn(key).numFmt = '@'),
  );
  ws.getColumn(width).hidden = true;
  ws.views = [{ state: 'frozen', xSplit: 1, ySplit: FIRST_DATA_ROW - 1 }];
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
export function readGarageReconInvoiceSheet(
  wb: ExcelJS.Workbook,
): GarageReconInvoiceParsedRow[] | null {
  const ws = wb.getWorksheet(GARAGE_RECON_INVOICE_SHEET);
  if (!ws) return null;
  const columns = new Map<number, GarageReconInvoiceColumnKey>();
  ws.getRow(1).eachCell((cell, index) => {
    const name = garageReconHeaderText(String(text(cell) ?? ''));
    const column = GARAGE_RECON_INVOICE_COLUMNS.find((c) => c.header === name);
    if (column) columns.set(index, column.key);
  });
  if (columns.size !== GARAGE_RECON_INVOICE_COLUMNS.length) return null;
  const rows: GarageReconInvoiceParsedRow[] = [];
  ws.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const cells: GarageReconInvoiceParsedRow['cells'] = {};
    columns.forEach((key, index) => {
      const value = text(row.getCell(index));
      if (value !== null) cells[key] = value;
    });
    if (cells.rowKey?.toUpperCase() === GARAGE_RECON_EXAMPLE_KEY) return;
    if (Object.keys(cells).length) rows.push({ rowNumber, cells });
  });
  return rows;
}
