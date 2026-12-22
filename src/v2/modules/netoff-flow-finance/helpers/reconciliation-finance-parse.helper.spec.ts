import * as ExcelJS from 'exceljs';

import {
  RECON_COLUMNS,
  RECON_META_SHEET,
  RECON_SHEET,
} from './reconciliation-finance-columns';
import { parseReconciliationFile } from './reconciliation-finance-parse.helper';

async function file(headers: string[], rows: unknown[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(RECON_SHEET);
  ws.addRow(headers);
  rows.forEach((r) => ws.addRow(r));
  wb.addWorksheet(RECON_META_SHEET).getCell('A1').value = 'batch-1';
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const headers = RECON_COLUMNS.map((c) => c.header as string);

describe('parseReconciliationFile', () => {
  it('nhận cột theo tiêu đề khi đổi thứ tự, đổi ngày về YYYY-MM-DD', async () => {
    const reversed = [...headers].reverse();
    const row = reversed.map((h) => {
      if (h === 'Mã dòng tiền') return 'BNK-1';
      if (h === 'Ngày') return new Date(Date.UTC(2026, 0, 5));
      return null;
    });
    const parsed = await parseReconciliationFile(await file(reversed, [row]));
    expect(parsed).toEqual({
      batchId: 'batch-1',
      rows: [{ rowNumber: 2, cells: { code: 'BNK-1', date: '2026-01-05' } }],
    });
  });

  it('bỏ dòng trống, báo thiếu cột', async () => {
    const blank = await parseReconciliationFile(
      await file(headers, [headers.map(() => null)]),
    );
    expect(blank.rows).toEqual([]);
    await expect(
      parseReconciliationFile(await file(headers.slice(1), [])),
    ).rejects.toThrow('File thiếu cột: Mã dòng tiền');
  });

  it('không phải xlsx thì từ chối', async () => {
    await expect(parseReconciliationFile(Buffer.from('abc'))).rejects.toThrow(
      'Không đọc được file Excel',
    );
  });
});
