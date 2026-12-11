import { BadRequestException } from '@nestjs/common';

import {
  xlsxImportFileFilter,
  xlsxImportUploadOptions,
} from './upload-options.helper';
import { XLSX_IMPORT_MAX_BYTES } from './xlsx-import.constants';

type FilterFile = Parameters<typeof xlsxImportFileFilter>[1];

function runFilter(file: Partial<FilterFile>): {
  error: Error | null;
  accepted: boolean;
} {
  let out = { error: null as Error | null, accepted: false };
  xlsxImportFileFilter({} as never, file as FilterFile, (error, accepted) => {
    out = { error, accepted };
  });
  return out;
}

describe('upload-options.helper', () => {
  it('mặc định giới hạn 10 MB, 1 file và có fileFilter', () => {
    const opts = xlsxImportUploadOptions();
    expect(opts.limits).toEqual({ fileSize: XLSX_IMPORT_MAX_BYTES, files: 1 });
    expect(opts.fileFilter).toBe(xlsxImportFileFilter);
  });

  it('cho phép ghi đè giới hạn', () => {
    expect(
      xlsxImportUploadOptions({ maxBytes: 1024, maxFiles: 5 }).limits,
    ).toEqual({
      fileSize: 1024,
      files: 5,
    });
  });

  it.each([
    [
      'a.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ],
    ['a.CSV', 'text/csv'],
    ['a.csv', 'application/vnd.ms-excel'],
  ])('nhận %s (%s)', (originalname, mimetype) => {
    expect(runFilter({ originalname, mimetype })).toEqual({
      error: null,
      accepted: true,
    });
  });

  it.each([
    ['a.pdf', 'application/pdf'],
    ['a.xls', 'application/vnd.ms-excel'],
    ['a.xlsx', 'image/png'],
  ])('từ chối %s (%s)', (originalname, mimetype) => {
    const res = runFilter({ originalname, mimetype });
    expect(res.accepted).toBe(false);
    expect(res.error).toBeInstanceOf(BadRequestException);
  });
});
