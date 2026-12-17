import * as ExcelJS from 'exceljs';

import { reconCase, reconVoucher } from '../testing/garage-recon.fixtures';
import {
  GARAGE_RECON_LIST_SHEET,
  GARAGE_RECON_META_SHEET,
  GARAGE_RECON_SHEET,
  garageReconColumnLetter as col,
  type GarageReconColumnKey,
} from './garage-recon-columns';
import {
  GARAGE_RECON_COLUMN_NOTES,
  GARAGE_RECON_EXAMPLE_KEY,
  GARAGE_RECON_REQUIRED_KEYS,
} from './garage-recon-guide';
import { buildGarageReconSnapshot } from './garage-recon-snapshot.helper';
import {
  buildGarageReconWorkbook,
  garageReconValidation,
} from './garage-recon-workbook.helper';

/** ExcelJS đọc lại ghi chú dạng `{ texts: [{ text }] }` hoặc chuỗi. */
function noteText(note: ExcelJS.Cell['note']): string {
  if (!note) return '';
  if (typeof note === 'string') return note;
  return (note.texts ?? []).map((t) => t.text).join('');
}

async function load(buffer: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  return wb;
}

describe('buildGarageReconWorkbook', () => {
  it('ghi PDV + phiếu, mã lô ẩn, danh mục ẩn, cột khóa xám, khóa dòng ẩn', async () => {
    const { sheet } = buildGarageReconSnapshot({
      cases: [reconCase()],
      vouchers: [reconVoucher()],
    });
    const wb = await load(
      await buildGarageReconWorkbook({ batchId: 'batch-1', rows: sheet }),
    );
    const ws = wb.getWorksheet(GARAGE_RECON_SHEET)!;
    expect(ws.getCell('A1').value).toBe('Mã PDV (*)');
    expect(ws.getCell(`${col('caseCode')}3`).value).toBe('GR-PDV-001');
    expect(ws.getCell(`${col('voucherCode')}3`).value).toBe('PT-001');
    expect(ws.getCell(`${col('type')}3`).value).toBe('Thu');
    expect(ws.getCell(`${col('rowKey')}5`).value).toBe(3);
    expect(ws.getColumn(col('rowKey')).hidden).toBe(true);
    const fill = ws.getCell(`${col('caseCode')}3`).fill as ExcelJS.FillPattern;
    expect(fill.fgColor).toEqual({ argb: 'FFEDEDED' });
    const meta = wb.getWorksheet(GARAGE_RECON_META_SHEET)!;
    expect(meta.state).toBe('veryHidden');
    expect(meta.getCell('A1').value).toBe('batch-1');
    expect(wb.getWorksheet(GARAGE_RECON_LIST_SHEET)!.state).toBe('hidden');
    expect(ws.getCell(`${col('type')}10`).dataValidation).toMatchObject({
      type: 'list',
      formulae: ['loai'],
    });
  });

  it('header: cột bắt buộc có (*), mọi ô tiêu đề có ghi chú; hàng 2 là ví dụ, cố định 2 hàng', async () => {
    const { sheet } = buildGarageReconSnapshot({
      cases: [reconCase()],
      vouchers: [],
    });
    const wb = await load(
      await buildGarageReconWorkbook({ batchId: 'b', rows: sheet }),
    );
    const ws = wb.getWorksheet(GARAGE_RECON_SHEET)!;
    const header = (key: GarageReconColumnKey) => ws.getCell(`${col(key)}1`);
    for (const key of GARAGE_RECON_REQUIRED_KEYS) {
      expect(header(key).value as string).toMatch(/ \(\*\)$/);
    }
    expect(header('partner').value).toBe('Đối tượng');
    expect(header('status').value).toBe('Trạng thái');
    for (const key of Object.keys(GARAGE_RECON_COLUMN_NOTES)) {
      expect(noteText(header(key as GarageReconColumnKey).note)).toBe(
        GARAGE_RECON_COLUMN_NOTES[key as GarageReconColumnKey],
      );
    }
    expect(ws.getCell(`${col('rowKey')}2`).value).toBe(
      GARAGE_RECON_EXAMPLE_KEY,
    );
    expect(ws.getCell(`${col('type')}2`).value).toBe('Thu');
    expect(ws.getCell(`${col('note')}2`).font?.italic).toBe(true);
    expect(ws.views[0]).toMatchObject({
      state: 'frozen',
      xSplit: 1,
      ySplit: 2,
    });
  });

  it('nội dung theo loại; số tiền > 0; cột thông tin không có dropdown', () => {
    expect(garageReconValidation('content', 7)?.formulae).toEqual([
      `IF($${col('type')}7="Chi",noi_dung_chi,noi_dung_thu)`,
    ]);
    expect(garageReconValidation('amount', 2)).toMatchObject({
      type: 'decimal',
      operator: 'greaterThan',
    });
    expect(garageReconValidation('caseCode', 2)).toBeNull();
    expect(garageReconValidation('partner', 2)).toBeNull();
  });
});
