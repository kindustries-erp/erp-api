import * as ExcelJS from 'exceljs';

import {
  XlsxImportFileError,
  importFileExtension,
  readImportWorkbook,
} from './workbook-reader.helper';

async function xlsxBuffer(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet('Hướng dẫn').addRow(['đọc kỹ']);
  wb.addWorksheet('Template').addRow(['Mã', 'Số lượng']);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe('workbook-reader.helper', () => {
  it('importFileExtension', () => {
    expect(importFileExtension('a.b.XLSX')).toBe('xlsx');
    expect(importFileExtension('noext')).toBe('');
  });

  it('đọc xlsx: sheet đầu hoặc theo tên', async () => {
    const buffer = await xlsxBuffer();
    const first = await readImportWorkbook({ buffer, originalname: 'f.xlsx' });
    expect(first.name).toBe('Hướng dẫn');
    const named = await readImportWorkbook(
      { buffer, originalname: 'f.xlsx' },
      { sheetName: 'Template' },
    );
    expect(named.getRow(1).getCell(2).value).toBe('Số lượng');
  });

  it('sheet không tồn tại thì báo lỗi rõ tên sheet', async () => {
    const buffer = await xlsxBuffer();
    await expect(
      readImportWorkbook(
        { buffer, originalname: 'f.xlsx' },
        { sheetName: 'X' },
      ),
    ).rejects.toThrow('Không tìm thấy sheet "X"');
  });

  it('đọc csv UTF-8 có BOM, giữ nguyên chuỗi ngày', async () => {
    const buffer = Buffer.from('\uFEFFMã,Ngày\nVT-A,07-30-2026\n', 'utf-8');
    const ws = await readImportWorkbook({ buffer, originalname: 'f.csv' });
    expect(ws.getRow(1).getCell(1).value).toBe('Mã');
    expect(ws.getRow(2).getCell(2).value).toBe('07-30-2026');
  });

  it('file rỗng, sai đuôi hoặc hỏng thì ném XlsxImportFileError', async () => {
    await expect(
      readImportWorkbook({ buffer: Buffer.alloc(0), originalname: 'a.xlsx' }),
    ).rejects.toThrow('Vui lòng chọn file');
    await expect(
      readImportWorkbook({ buffer: Buffer.from('x'), originalname: 'a.pdf' }),
    ).rejects.toThrow('Chỉ nhận file .xlsx hoặc .csv');
    const broken = readImportWorkbook({
      buffer: Buffer.from('not a zip'),
      originalname: 'a.xlsx',
    });
    await expect(broken).rejects.toBeInstanceOf(XlsxImportFileError);
    await expect(broken).rejects.toThrow('Không đọc được file');
  });
});
