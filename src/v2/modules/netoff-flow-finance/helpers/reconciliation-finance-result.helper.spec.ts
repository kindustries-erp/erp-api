import * as ExcelJS from 'exceljs';

import { RECON_SHEET } from './reconciliation-finance-columns';
import {
  buildReconResultWorkbook,
  RECON_RESULT_LABELS as L,
  reconResultLabels,
} from './reconciliation-finance-result.helper';

const rows = [2, 3, 4, 5].map((rowNumber) => ({ rowNumber }));

describe('reconResultLabels', () => {
  it('gán nhãn áp dụng, bỏ qua, không đổi theo số dòng', () => {
    const labels = reconResultLabels(
      rows,
      [
        { rowNumber: 2, applied: true },
        { rowNumber: 3, applied: false },
      ],
      [],
    );
    expect(labels.get(2)).toBe(L.applied);
    expect(labels.get(3)).toBe(L.skipped);
    expect(labels.get(4)).toBe(L.unchanged);
  });

  it('dòng có nhiều thay đổi, chỉ cần một thay đổi đã áp là "Đã áp dụng"', () => {
    const labels = reconResultLabels(
      rows,
      [
        { rowNumber: 2, applied: true },
        { rowNumber: 2, applied: false },
      ],
      [],
    );
    expect(labels.get(2)).toBe(L.applied);
  });

  it('dòng lỗi gộp lý do; dòng đã áp không bị ghi đè; bỏ qua rowNumber 0', () => {
    const labels = reconResultLabels(rows, [{ rowNumber: 2, applied: true }], [
      { rowNumber: 2, message: 'không dùng' },
      { rowNumber: 4, message: 'Sai số tiền' },
      { rowNumber: 4, message: 'Thiếu mã' },
      { rowNumber: 0, message: 'lỗi chung' },
    ] as never);
    expect(labels.get(2)).toBe(L.applied);
    expect(labels.get(4)).toBe(`${L.error}: Sai số tiền; Thiếu mã`);
    expect(labels.has(0)).toBe(false);
  });
});

describe('buildReconResultWorkbook', () => {
  it('thêm cột "Kết quả" ở cuối sheet Đối chiếu', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(RECON_SHEET);
    ws.addRow(['Mã', 'Số tiền']);
    ws.addRow(['PT001', 100]);
    ws.addRow(['PT002', 200]);
    const original = Buffer.from(await wb.xlsx.writeBuffer());

    const out = await buildReconResultWorkbook(
      original,
      new Map([
        [2, L.applied],
        [3, L.skipped],
      ]),
    );

    const read = new ExcelJS.Workbook();
    await read.xlsx.load(out as unknown as ArrayBuffer);
    const sheet = read.getWorksheet(RECON_SHEET)!;
    expect(sheet.getRow(1).getCell(3).value).toBe('Kết quả');
    expect(sheet.getRow(2).getCell(3).value).toBe(L.applied);
    expect(sheet.getRow(3).getCell(3).value).toBe(L.skipped);
  });

  it('không có sheet Đối chiếu thì trả file như cũ', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('Khác').addRow(['x']);
    const original = Buffer.from(await wb.xlsx.writeBuffer());
    const out = await buildReconResultWorkbook(original, new Map());
    const read = new ExcelJS.Workbook();
    await read.xlsx.load(out as unknown as ArrayBuffer);
    expect(read.getWorksheet('Khác')?.getRow(1).getCell(2).value).toBeNull();
  });
});
