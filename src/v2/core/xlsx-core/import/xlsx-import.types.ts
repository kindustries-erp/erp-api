import { ImportErrorCode } from './xlsx-import.constants';

export type ImportCellType = 'string' | 'number' | 'date' | 'boolean' | 'enum';

/** Khai báo một cột trong file import. */
export interface ImportColumnDef<T extends object> {
  /** Field nhận được trong dữ liệu dòng. */
  key: keyof T & string;
  /** Tên cột chuẩn (dùng cho template và báo lỗi). */
  header: string;
  /** Tên khác được chấp nhận khi dò header (so khớp bỏ dấu, không phân biệt hoa thường). */
  aliases?: string[];
  type: ImportCellType;
  required?: boolean;
  /** Danh sách giá trị hợp lệ khi `type = 'enum'` (so khớp không phân biệt hoa thường). */
  enumValues?: readonly string[];
  /** Giới hạn cho `number`. */
  min?: number;
  max?: number;
  /** Giới hạn độ dài cho `string`. */
  maxLength?: number;
  /** Chuẩn hóa thêm sau khi ép kiểu, ví dụ upper-case mã. */
  transform?: (value: unknown) => unknown;
  /** Validate riêng của cột; trả thông điệp lỗi hoặc `null`. */
  validate?: (value: unknown, row: Partial<T>) => string | null;
  /**
   * Ô sai kiểu / sai ràng buộc / `validate` không đạt thì làm gì (mặc định `error`).
   * `warn`: lấy giá trị `null`, ghi cảnh báo và text gốc vào `invalid[key]`, không chặn import.
   * Ô trống của cột `required` luôn là lỗi.
   */
  onInvalid?: 'error' | 'warn';
  /** Cho template. */
  width?: number;
  example?: unknown;
  note?: string;
}

/** Schema mô tả file import của một module. */
export interface ImportSchema<T extends object> {
  columns: ImportColumnDef<T>[];
  /** Sheet cần đọc; mặc định sheet đầu tiên. */
  sheetName?: string;
  /** Số dòng đầu được quét để tìm header (mặc định 20). */
  headerScanRows?: number;
  /** Số dòng dữ liệu tối đa (mặc định 5000). */
  maxRows?: number;
  /** Các field tạo khóa duy nhất; trùng thì báo `DUPLICATE`. */
  uniqueBy?: (keyof T & string)[];
  /** Dừng đọc khi gặp dòng thỏa điều kiện (giá trị thô theo cột, đánh số từ 1). */
  stopWhen?: (rawValues: unknown[]) => boolean;
}

export type ImportIssueSeverity = 'error' | 'warning';

export interface ImportRowError {
  /** Số dòng trên sheet (đánh số từ 1); 0 khi lỗi cấp file. */
  row: number;
  /** Tên cột (header chuẩn) khi lỗi thuộc một ô. */
  column?: string;
  code: ImportErrorCode;
  message: string;
  /** Mặc định `error` (chặn import); `warning` chỉ để người dùng biết. */
  severity?: ImportIssueSeverity;
  /** `key` của cột (field trong schema) để giao diện biết ô nào cần sửa. */
  key?: string;
}

/** Giá trị thô (dạng text như người dùng thấy trong file) của một dòng, theo `key` cột. */
export interface ImportRawRow {
  rowNumber: number;
  values: Record<string, string>;
}

/**
 * Bản vá người dùng sửa trên giao diện, áp lên file trước khi ép kiểu:
 * `cells[rowNumber][key]` thay giá trị ô (`null` = để trống), `skipRows` bỏ qua cả dòng.
 */
export interface ImportOverrides {
  cells?: Record<number, Record<string, string | null>>;
  skipRows?: number[];
}

export interface ImportParsedRow<T> {
  rowNumber: number;
  data: T;
  /** Text gốc của các ô bị cảnh báo (cột `onInvalid: 'warn'`); không trả thẳng ra client. */
  invalid?: Partial<Record<keyof T & string, string>>;
}

export interface ImportParseResult<T> {
  /** Dòng hợp lệ ở bước parse. */
  rows: ImportParsedRow<T>[];
  errors: ImportRowError[];
  warnings: ImportRowError[];
  /** Số dòng có dữ liệu đã đọc (không tính dòng trống và dòng bỏ qua). */
  totalRows: number;
  headerRow: number;
  /** Text thô (đã áp bản vá) của mọi dòng đã đọc, theo số dòng. */
  rawByRow: Record<number, Record<string, string>>;
  /** Dòng bị bỏ qua theo `overrides.skipRows` (có trong file). */
  skippedRows: number[];
}

export interface ImportPreview<T> {
  dryRun: boolean;
  totalRows: number;
  validCount: number;
  errorCount: number;
  warningCount: number;
  rows: ImportParsedRow<T>[];
  errors: ImportRowError[];
  warnings: ImportRowError[];
  /** Số liệu riêng của module (ví dụ `toCreate`, `toUpdate`), điền qua hook `summarize`. */
  summary?: Record<string, number>;
  /** Giá trị thô của các dòng có lỗi hoặc cảnh báo, để người dùng sửa trên giao diện. */
  issueRows: ImportRawRow[];
  /** Dòng bị bỏ qua theo bản vá. */
  skippedRows: number[];
}

export interface ImportCommitOutcome<T, TResult> {
  preview: ImportPreview<T>;
  result: TResult;
}

/** File upload tối thiểu lõi cần (tương thích `Express.Multer.File`). */
export interface ImportUploadedFile {
  buffer: Buffer;
  originalname: string;
  mimetype?: string;
  size?: number;
}

export interface ImportRunOptions<TCtx> {
  dryRun?: boolean;
  ctx: TCtx;
  /** Bản vá sửa trên giao diện (đã kiểm bằng `parseImportOverrides`). */
  overrides?: ImportOverrides;
}

export interface ImportReferenceSheet {
  name: string;
  columns: { header: string; width?: number }[];
  rows: unknown[][];
}

export interface ImportTemplateOptions<T extends object> {
  /** Tên sheet nhập liệu (mặc định `schema.sheetName` hoặc `Template`). */
  sheetName?: string;
  /** Dòng ví dụ; mặc định lấy `example` của từng cột. */
  exampleRows?: Partial<T>[];
  /** Sheet tra cứu, ví dụ danh sách vật tư. */
  referenceSheets?: ImportReferenceSheet[];
  /** Số dòng áp dropdown enum (mặc định 1000). */
  validationRows?: number;
  /** Chỉnh thêm sau khi dựng (khóa màu cột, dropdown theo dòng, sheet ẩn, named range). */
  decorate?: (
    workbook: import('exceljs').Workbook,
    sheet: import('exceljs').Worksheet,
  ) => void;
}
