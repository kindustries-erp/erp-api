/** Dung lượng file import tối đa mặc định (10 MB). Module có thể ghi đè. */
export const XLSX_IMPORT_MAX_BYTES = 10 * 1024 * 1024;

/** Số dòng dữ liệu tối đa mặc định của một lần import. */
export const XLSX_IMPORT_MAX_ROWS = 5000;

/** Số dòng đầu sheet được quét để tìm dòng header. */
export const XLSX_IMPORT_HEADER_SCAN_ROWS = 20;

export const XLSX_IMPORT_ALLOWED_EXTENSIONS = ['xlsx', 'csv'] as const;

export const XLSX_IMPORT_ALLOWED_MIME_TYPES = [
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'application/csv',
  'application/vnd.ms-excel',
  'text/plain',
  'application/octet-stream',
] as const;

export const XLSX_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export enum ImportErrorCode {
  INVALID_FILE = 'INVALID_FILE',
  MISSING_HEADER = 'MISSING_HEADER',
  REQUIRED = 'REQUIRED',
  INVALID_STRING = 'INVALID_STRING',
  INVALID_NUMBER = 'INVALID_NUMBER',
  INVALID_DATE = 'INVALID_DATE',
  INVALID_BOOLEAN = 'INVALID_BOOLEAN',
  INVALID_ENUM = 'INVALID_ENUM',
  OUT_OF_RANGE = 'OUT_OF_RANGE',
  TOO_LONG = 'TOO_LONG',
  DUPLICATE = 'DUPLICATE',
  TOO_MANY_ROWS = 'TOO_MANY_ROWS',
  NO_DATA = 'NO_DATA',
  CUSTOM = 'CUSTOM',
  BUSINESS = 'BUSINESS',
}
