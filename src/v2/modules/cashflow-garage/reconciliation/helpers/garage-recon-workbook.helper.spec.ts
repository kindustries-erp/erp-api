import * as ExcelJS from 'exceljs';

import { reconCase, reconVoucher } from '../testing/garage-recon.fixtures';
import {
  GARAGE_RECON_LIST_SHEET,
  GARAGE_RECON_META_SHEET,
  GARAGE_RECON_SHEET,
  garageReconColumnLetter as col,
} from './garage-recon-columns';
import { buildGarageReconSnapshot } from './garage-recon-snapshot.helper';
import {
  buildGarageReconWorkbook,
  garageReconValidation,
} from './garage-recon-workbook.helper';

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
    expect(ws.getCell('A1').value).toBe('Mã PDV');
    expect(ws.getCell(`${col('caseCode')}2`).value).toBe('GR-PDV-001');
    expect(ws.getCell(`${col('voucherCode')}2`).value).toBe('PT-001');
    expect(ws.getCell(`${col('type')}2`).value).toBe('Thu');
    expect(ws.getCell(`${col('rowKey')}4`).value).toBe(3);
    expect(ws.getColumn(col('rowKey')).hidden).toBe(true);
    const fill = ws.getCell(`${col('caseCode')}2`).fill as ExcelJS.FillPattern;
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
