import * as ExcelJS from 'exceljs';

import {
  appendResultColumn,
  readBatchMeta,
  RECONCILIATION_META_SHEET,
  RECONCILIATION_RESULT_HEADER,
  reconciliationResultFileName,
  writeBatchMeta,
} from './reconciliation-workbook.helper';

describe('reconciliation-workbook.helper', () => {
  it('ghi và đọc lại mã lô qua sheet ẩn', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('Đối chiếu');
    writeBatchMeta(wb, 'batch-1');
    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(
      (await wb.xlsx.writeBuffer()) as unknown as ArrayBuffer,
    );
    expect(loaded.getWorksheet(RECONCILIATION_META_SHEET)?.state).toBe(
      'veryHidden',
    );
    expect(readBatchMeta(loaded)).toBe('batch-1');
  });

  it('không có sheet meta thì trả rỗng', () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('Đối chiếu');
    expect(readBatchMeta(wb)).toBe('');
  });

  it('thêm cột Kết quả sau cột cuối, bỏ nhãn của dòng tiêu đề trở lên', () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Đối chiếu');
    ws.getRow(2).values = ['Mã', 'Số tiền'];
    ws.getRow(3).values = ['A', 100];
    const column = appendResultColumn(
      ws,
      2,
      new Map([
        [1, 'bỏ'],
        [3, 'Đã áp dụng'],
      ]),
    );
    expect(column).toBe(3);
    expect(ws.getRow(2).getCell(3).value).toBe(RECONCILIATION_RESULT_HEADER);
    expect(ws.getRow(3).getCell(3).value).toBe('Đã áp dụng');
    expect(ws.getRow(1).getCell(3).value).toBeNull();
  });

  it('đặt tên file kết quả', () => {
    expect(reconciliationResultFileName('doi-chieu-sua.XLSX')).toBe(
      'doi-chieu-sua-ket-qua.xlsx',
    );
    expect(reconciliationResultFileName(null)).toBe('doi-chieu-ket-qua.xlsx');
  });
});
