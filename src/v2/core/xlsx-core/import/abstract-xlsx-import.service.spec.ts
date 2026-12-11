import { BadRequestException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';

import { AbstractXlsxImportService } from './abstract-xlsx-import.service';
import { ImportErrorCode } from './xlsx-import.constants';
import {
  ImportParsedRow,
  ImportPreview,
  ImportRowError,
  ImportSchema,
} from './xlsx-import.types';

type BomLine = { sku: string; qty: number };
type Ctx = { userId: string };

/** Lớp con test, mô phỏng import dòng BOM: SKU "BAD" không tồn tại trong DB. */
class FakeBomImport extends AbstractXlsxImportService<
  BomLine,
  Ctx,
  { inserted: number }
> {
  protected readonly schema: ImportSchema<BomLine> = {
    sheetName: 'Template',
    uniqueBy: ['sku'],
    columns: [
      {
        key: 'sku',
        header: 'Mã linh kiện',
        type: 'string',
        required: true,
        example: 'VT-A',
      },
      {
        key: 'qty',
        header: 'Số lượng',
        type: 'number',
        required: true,
        min: 0.0001,
        example: 1,
      },
    ],
  };

  readonly commitSpy = jest.fn(
    async (rows: ImportParsedRow<BomLine>[], _ctx: Ctx) => ({
      inserted: rows.length,
    }),
  );
  readonly businessSpy = jest.fn(
    async (rows: ImportParsedRow<BomLine>[]): Promise<ImportRowError[]> =>
      rows
        .filter((r) => r.data.sku === 'BAD')
        .map((r) => ({
          row: r.rowNumber,
          column: 'Mã linh kiện',
          code: ImportErrorCode.BUSINESS,
          message: 'không tồn tại',
        })),
  );

  protected commit(rows: ImportParsedRow<BomLine>[], ctx: Ctx) {
    return this.commitSpy(rows, ctx);
  }

  protected validateBusiness(rows: ImportParsedRow<BomLine>[]) {
    return this.businessSpy(rows);
  }
}

async function fileOf(rows: unknown[][], name = 'bom.xlsx') {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Template');
  rows.forEach((r) => ws.addRow(r));
  return {
    buffer: Buffer.from(await wb.xlsx.writeBuffer()),
    originalname: name,
  };
}

const ctx = { userId: 'u1' };

describe('AbstractXlsxImportService', () => {
  let service: FakeBomImport;

  beforeEach(() => {
    service = new FakeBomImport();
  });

  it('dryRun trả bản xem trước, gộp lỗi nghiệp vụ và không gọi commit', async () => {
    const file = await fileOf([
      ['Mã linh kiện', 'Số lượng'],
      ['VT-A', 2],
      ['BAD', 1],
      ['VT-C', 'x'],
    ]);
    const res = (await service.run(file, {
      dryRun: true,
      ctx,
    })) as ImportPreview<BomLine>;
    expect(res).toMatchObject({
      dryRun: true,
      totalRows: 3,
      validCount: 1,
      errorCount: 2,
    });
    expect(res.rows).toEqual([{ rowNumber: 2, data: { sku: 'VT-A', qty: 2 } }]);
    expect(res.errors.map((e) => [e.row, e.code])).toEqual([
      [3, ImportErrorCode.BUSINESS],
      [4, ImportErrorCode.INVALID_NUMBER],
    ]);
    expect(service.commitSpy).not.toHaveBeenCalled();
  });

  it('chạy thật khi còn lỗi: ném 400 kèm errors và không commit', async () => {
    const file = await fileOf([
      ['Mã linh kiện', 'Số lượng'],
      ['VT-A', 2],
      ['BAD', 1],
    ]);
    const err = await service.run(file, { ctx }).catch((e) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.getResponse()).toMatchObject({
      message: 'File có 1 lỗi, chưa ghi dữ liệu nào',
      errors: [
        expect.objectContaining({ row: 3, code: ImportErrorCode.BUSINESS }),
      ],
    });
    expect(service.commitSpy).not.toHaveBeenCalled();
  });

  it('chạy thật khi hợp lệ: commit đúng một lần với ctx', async () => {
    const file = await fileOf([
      ['Mã linh kiện', 'Số lượng'],
      ['VT-A', 2],
      ['VT-B', 3],
    ]);
    const res = await service.run(file, { ctx });
    expect(service.commitSpy).toHaveBeenCalledTimes(1);
    expect(service.commitSpy.mock.calls[0][1]).toBe(ctx);
    expect(res).toMatchObject({
      preview: { dryRun: false, validCount: 2 },
      result: { inserted: 2 },
    });
  });

  it('file hỏng: 400 với thông điệp an toàn, không lộ lỗi nội bộ', async () => {
    const warn = jest
      .spyOn(service['logger'], 'warn')
      .mockImplementation(() => undefined);
    const err = await service
      .run(
        { buffer: Buffer.from('not a zip'), originalname: 'a.xlsx' },
        { ctx },
      )
      .catch((e) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.getResponse()).toMatchObject({
      message: 'Không đọc được file, vui lòng kiểm tra định dạng',
      errors: [
        {
          row: 0,
          code: ImportErrorCode.INVALID_FILE,
          message: expect.any(String),
        },
      ],
    });
    expect(warn).toHaveBeenCalled();
    expect(service.businessSpy).not.toHaveBeenCalled();
  });

  it('không có dòng hợp lệ thì bỏ qua validateBusiness', async () => {
    const file = await fileOf([['Mã linh kiện', 'Số lượng']]);
    const res = await service.preview(file, ctx);
    expect(res.errors).toEqual([
      expect.objectContaining({ code: ImportErrorCode.NO_DATA }),
    ]);
    expect(service.businessSpy).not.toHaveBeenCalled();
  });

  it('buildTemplate sinh file đọc lại được bằng chính service', async () => {
    const buffer = await service.buildTemplate();
    const res = await service.preview(
      { buffer, originalname: 'template.xlsx' },
      ctx,
    );
    expect(res.errors).toEqual([]);
    expect(res.rows[0].data).toEqual({ sku: 'VT-A', qty: 1 });
  });

  it('validateBusiness severity=warning: vào warnings, không loại dòng, vẫn commit; summarize điền summary', async () => {
    class WarnImport extends FakeBomImport {
      protected validateBusiness(rows: ImportParsedRow<BomLine>[]) {
        return Promise.resolve(
          rows
            .filter((r) => r.data.sku === 'OLD')
            .map((r) => ({
              row: r.rowNumber,
              code: ImportErrorCode.BUSINESS,
              message: 'mã cũ, sẽ cập nhật',
              severity: 'warning' as const,
            })),
        );
      }
      protected summarize(rows: ImportParsedRow<BomLine>[]) {
        return Promise.resolve({ total: rows.length });
      }
    }
    const svc = new WarnImport();
    const file = await fileOf([
      ['Mã linh kiện', 'Số lượng'],
      ['OLD', 1],
      ['NEW', 2],
    ]);
    const preview = await svc.preview(file, ctx);
    expect(preview).toMatchObject({
      validCount: 2,
      errorCount: 0,
      warningCount: 1,
      summary: { total: 2 },
      warnings: [expect.objectContaining({ row: 2, severity: 'warning' })],
    });
    await svc.run(file, { ctx });
    expect(svc.commitSpy).toHaveBeenCalledTimes(1);
  });

  it('overrides: sửa dòng lỗi thì commit được; issueRows chỉ gồm dòng lỗi/cảnh báo; skippedRows', async () => {
    const file = await fileOf([
      ['Mã linh kiện', 'Số lượng'],
      ['VT-A', 2],
      ['BAD', 1],
      ['VT-C', 'x'],
    ]);
    const before = await service.preview(file, ctx);
    expect(before.issueRows).toEqual([
      { rowNumber: 3, values: { sku: 'BAD', qty: '1' } },
      { rowNumber: 4, values: { sku: 'VT-C', qty: 'x' } },
    ]);
    expect(before.skippedRows).toEqual([]);

    const overrides = { cells: { 3: { sku: 'VT-B' } }, skipRows: [4] };
    const after = await service.preview(file, ctx, overrides);
    expect(after).toMatchObject({
      errorCount: 0,
      validCount: 2,
      issueRows: [],
      skippedRows: [4],
    });

    const res = await service.run(file, { ctx, overrides });
    expect(res).toMatchObject({ result: { inserted: 2 } });
    expect(service.commitSpy.mock.calls[0][0].map((r) => r.data.sku)).toEqual([
      'VT-A',
      'VT-B',
    ]);
  });
});
