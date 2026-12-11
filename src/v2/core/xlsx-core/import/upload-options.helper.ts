import { BadRequestException } from '@nestjs/common';
import { MulterOptions } from '@nestjs/platform-express/multer/interfaces/multer-options.interface';

import { importFileExtension } from './workbook-reader.helper';
import {
  XLSX_IMPORT_ALLOWED_EXTENSIONS,
  XLSX_IMPORT_ALLOWED_MIME_TYPES,
  XLSX_IMPORT_MAX_BYTES,
} from './xlsx-import.constants';

type MulterFileFilter = NonNullable<MulterOptions['fileFilter']>;

/** Kiểm đuôi `.xlsx/.csv` và mimetype của file upload. */
export const xlsxImportFileFilter: MulterFileFilter = (
  _req,
  file,
  callback,
) => {
  const ext = importFileExtension(file.originalname ?? '');
  const extOk = (XLSX_IMPORT_ALLOWED_EXTENSIONS as readonly string[]).includes(
    ext,
  );
  const mimeOk =
    !file.mimetype ||
    (XLSX_IMPORT_ALLOWED_MIME_TYPES as readonly string[]).includes(
      file.mimetype,
    );
  if (extOk && mimeOk) return callback(null, true);
  return callback(
    new BadRequestException('Chỉ nhận file .xlsx hoặc .csv'),
    false,
  );
};

/**
 * Tùy chọn Multer cho endpoint import (đúng security-baseline mục 4):
 * `limits.fileSize` và `fileFilter`. Dùng: `FileInterceptor('file', xlsxImportUploadOptions())`.
 */
export function xlsxImportUploadOptions(
  options: { maxBytes?: number; maxFiles?: number } = {},
): MulterOptions {
  return {
    limits: {
      fileSize: options.maxBytes ?? XLSX_IMPORT_MAX_BYTES,
      files: options.maxFiles ?? 1,
    },
    fileFilter: xlsxImportFileFilter,
  };
}
