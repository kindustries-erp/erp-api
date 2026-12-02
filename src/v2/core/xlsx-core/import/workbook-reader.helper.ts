import * as ExcelJS from 'exceljs';
import { PassThrough } from 'stream';

import {
  ImportErrorCode,
  XLSX_IMPORT_ALLOWED_EXTENSIONS,
} from './xlsx-import.constants';
import { ImportUploadedFile } from './xlsx-import.types';

/** Lỗi cấp file (thông điệp an toàn để trả cho client). `cause` chỉ dùng để log phía server. */
export class XlsxImportFileError extends Error {
  readonly code = ImportErrorCode.INVALID_FILE;

  constructor(
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'XlsxImportFileError';
  }
}

export function importFileExtension(filename: string): string {
  const dot = filename.lastIndexOf('.');
  return dot >= 0 ? filename.slice(dot + 1).toLowerCase() : '';
}

async function loadCsv(buffer: Buffer): Promise<ExcelJS.Worksheet> {
  const wb = new ExcelJS.Workbook();
  const stream = new PassThrough();
  stream.end(buffer.toString('utf-8').replace(/^\uFEFF/, ''));
  // Giữ nguyên chuỗi: tránh exceljs tự đoán ngày theo MM-DD-YYYY; lõi tự ép kiểu.
  return wb.csv.read(stream, { map: (value: unknown) => value });
}

async function loadXlsx(
  buffer: Buffer,
  sheetName?: string,
): Promise<ExcelJS.Worksheet> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const sheet = sheetName ? wb.getWorksheet(sheetName) : wb.worksheets[0];
  if (!sheet) {
    throw new XlsxImportFileError(
      sheetName
        ? `Không tìm thấy sheet "${sheetName}" trong file`
        : 'File Excel không có sheet nào',
    );
  }
  return sheet;
}

/**
 * Đọc file upload thành worksheet. Nhận `.xlsx` (chọn `sheetName` hoặc sheet đầu)
 * và `.csv` (UTF-8, bỏ BOM). File sai định dạng hoặc hỏng ném `XlsxImportFileError`.
 */
export async function readImportWorkbook(
  file: ImportUploadedFile,
  options: { sheetName?: string } = {},
): Promise<ExcelJS.Worksheet> {
  if (!file?.buffer?.length)
    throw new XlsxImportFileError('Vui lòng chọn file');
  const ext = importFileExtension(file.originalname ?? '');
  if (!(XLSX_IMPORT_ALLOWED_EXTENSIONS as readonly string[]).includes(ext)) {
    throw new XlsxImportFileError('Chỉ nhận file .xlsx hoặc .csv');
  }
  try {
    return ext === 'csv'
      ? await loadCsv(file.buffer)
      : await loadXlsx(file.buffer, options.sheetName);
  } catch (error) {
    if (error instanceof XlsxImportFileError) throw error;
    throw new XlsxImportFileError(
      'Không đọc được file, vui lòng kiểm tra định dạng',
      error,
    );
  }
}
