import { BadRequestException, Logger } from '@nestjs/common';

import { parseImportRows } from './row-parser.helper';
import { buildImportTemplate } from './template-builder.helper';
import {
  XlsxImportFileError,
  readImportWorkbook,
} from './workbook-reader.helper';
import {
  ImportCommitOutcome,
  ImportOverrides,
  ImportParsedRow,
  ImportPreview,
  ImportRowError,
  ImportRunOptions,
  ImportSchema,
  ImportTemplateOptions,
  ImportUploadedFile,
} from './xlsx-import.types';

/**
 * Base điều phối một luồng import Excel/CSV: đọc file → parse theo `schema`
 * → `validateBusiness` (tra DB theo lô) → trả bản xem trước hoặc `commit`.
 *
 * Module kế thừa khai báo `schema`, viết `commit` (tự mở transaction, khóa, audit)
 * và tùy chọn `validateBusiness`. Lõi không truy cập DB.
 */
export abstract class AbstractXlsxImportService<
  T extends object,
  TCtx = undefined,
  TResult = unknown,
> {
  protected readonly logger = new Logger(this.constructor.name);

  protected abstract readonly schema: ImportSchema<T>;

  /** Ghi dữ liệu; chỉ được gọi khi không còn lỗi nào. */
  protected abstract commit(
    rows: ImportParsedRow<T>[],
    ctx: TCtx,
  ): Promise<TResult>;

  /**
   * Kiểm tra nghiệp vụ cần DB (mã tồn tại, trùng với dữ liệu đã có...). Mặc định không có lỗi.
   * Kết quả `severity: 'warning'` chỉ là cảnh báo (không loại dòng); còn lại là lỗi chặn import.
   */
  protected validateBusiness(
    _rows: ImportParsedRow<T>[],
    _ctx: TCtx,
  ): Promise<ImportRowError[]> {
    return Promise.resolve([]);
  }

  /** Số liệu riêng cho bản xem trước (ví dụ số dòng tạo mới / cập nhật). Mặc định không có. */
  protected summarize(
    _rows: ImportParsedRow<T>[],
    _ctx: TCtx,
  ): Promise<Record<string, number> | undefined> {
    return Promise.resolve(undefined);
  }

  /** Đọc, parse (áp bản vá `overrides` nếu có) và kiểm tra nghiệp vụ; không ghi DB. */
  async preview(
    file: ImportUploadedFile,
    ctx: TCtx,
    overrides?: ImportOverrides,
  ): Promise<ImportPreview<T>> {
    const sheet = await this.readSheet(file);
    const parsed = parseImportRows(sheet, this.schema, overrides);
    const businessIssues = parsed.rows.length
      ? await this.validateBusiness(parsed.rows, ctx)
      : [];
    const businessWarnings = businessIssues.filter(
      (e) => e.severity === 'warning',
    );
    const businessErrors = businessIssues
      .filter((e) => e.severity !== 'warning')
      .map((e) => ({ ...e, severity: 'error' as const }));
    const badRows = new Set(
      businessErrors.filter((e) => e.row > 0).map((e) => e.row),
    );
    const rows = parsed.rows.filter((r) => !badRows.has(r.rowNumber));
    const byRow = (a: ImportRowError, b: ImportRowError) => a.row - b.row;
    const errors = [...parsed.errors, ...businessErrors].sort(byRow);
    const warnings = [...parsed.warnings, ...businessWarnings].sort(byRow);
    const summary = rows.length ? await this.summarize(rows, ctx) : undefined;
    const issueRowNumbers = [
      ...new Set([...errors, ...warnings].map((e) => e.row)),
    ].filter((r) => parsed.rawByRow[r]);
    return {
      dryRun: true,
      totalRows: parsed.totalRows,
      validCount: rows.length,
      errorCount: errors.length,
      warningCount: warnings.length,
      rows,
      errors,
      warnings,
      issueRows: issueRowNumbers
        .sort((a, b) => a - b)
        .map((r) => ({ rowNumber: r, values: parsed.rawByRow[r] })),
      skippedRows: parsed.skippedRows,
      ...(summary ? { summary } : {}),
    };
  }

  /**
   * `dryRun = true`: trả bản xem trước. Ngược lại: còn lỗi thì ném 400 kèm `errors`
   * và không ghi; hết lỗi thì gọi `commit` đúng một lần (cảnh báo không chặn).
   */
  async run(
    file: ImportUploadedFile,
    options: ImportRunOptions<TCtx>,
  ): Promise<ImportPreview<T> | ImportCommitOutcome<T, TResult>> {
    const preview = await this.preview(file, options.ctx, options.overrides);
    if (options.dryRun) return preview;
    if (preview.errorCount > 0) {
      throw new BadRequestException({
        message: `File có ${preview.errorCount} lỗi, chưa ghi dữ liệu nào`,
        errors: preview.errors,
        warnings: preview.warnings,
      });
    }
    const result = await this.commit(preview.rows, options.ctx);
    return { preview: { ...preview, dryRun: false }, result };
  }

  /** Sinh file template từ `schema`. */
  buildTemplate(options?: ImportTemplateOptions<T>): Promise<Buffer> {
    return buildImportTemplate(this.schema, options);
  }

  private async readSheet(file: ImportUploadedFile) {
    try {
      return await readImportWorkbook(file, {
        sheetName: this.schema.sheetName,
      });
    } catch (error) {
      if (!(error instanceof XlsxImportFileError)) throw error;
      if (error.cause) {
        this.logger.warn(
          `Đọc file import "${file?.originalname}" lỗi: ${error.cause instanceof Error ? error.cause.message : JSON.stringify(error.cause)}`,
        );
      }
      throw new BadRequestException({
        message: error.message,
        errors: [{ row: 0, code: error.code, message: error.message }],
      });
    }
  }
}
