import * as ExcelJS from 'exceljs';

import {
  reconCase,
  reconPnl,
  reconVoucher,
} from '../testing/garage-recon.fixtures';
import {
  GARAGE_RECON_LIST_SHEET,
  GARAGE_RECON_META_SHEET,
  GARAGE_RECON_SHEET,
  GARAGE_RECON_ZONE_COLORS,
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
  GARAGE_RECON_FILL_ZONE_LABEL,
  GARAGE_RECON_VIEW_ZONE_LABEL,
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

const argb = (cell: ExcelJS.Cell) =>
  (cell.fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb;

describe('buildGarageReconWorkbook', () => {
  it('layout Chi tiết trong kỳ: vùng điền ở đầu, dòng tổng, nhãn vùng, PDV rồi phiếu (cấp 2), 1 dòng trống', async () => {
    const { sheet } = buildGarageReconSnapshot({
      cases: [reconCase()],
      vouchers: [reconVoucher()],
      pnl: new Map([['c1', reconPnl()]]),
    });
    const wb = await load(
      await buildGarageReconWorkbook({ batchId: 'batch-1', rows: sheet }),
    );
    const ws = wb.getWorksheet(GARAGE_RECON_SHEET)!;
    // Cột: STT, Mã PDV, cột điền, Mã phiếu, Khóa dòng; rồi Hóa đơn đã gắn và cột Chi tiết trong kỳ.
    expect(ws.getCell('A4').value).toBe('STT');
    expect(ws.getCell('B4').value).toBe('Mã PDV (*)');
    expect(ws.getCell('C4').value).toBe('Loại (*)');
    expect(col('voucherCode') < col('linkedInvoices')).toBe(true);
    expect(ws.getCell(`${col('revenue')}4`).value).toBe('Tổng Doanh thu');
    // Dòng 1 SUM, dòng 2 SUBTOTAL theo cột PnL.
    const rev = col('revenue');
    expect(ws.getCell(`${rev}1`).value).toMatchObject({
      formula: `SUM(${rev}5:${rev}8)`,
      result: 150,
    });
    expect(ws.getCell(`${rev}2`).value).toMatchObject({
      formula: `SUBTOTAL(9,${rev}5:${rev}8)`,
    });
    // Dòng 3: nhãn hai vùng.
    expect(ws.getCell('A3').value).toBe(GARAGE_RECON_FILL_ZONE_LABEL);
    expect(ws.getCell(`${col('linkedInvoices')}3`).value).toBe(
      GARAGE_RECON_VIEW_ZONE_LABEL,
    );
    // Dòng 6 là PDV: in đậm, vùng điền xám, không dropdown; cột PnL là công thức.
    expect(ws.getCell(`${col('rowKey')}6`).value).toBe('CASE:c1');
    expect(ws.getCell(`${col('caseCode')}6`).font?.bold).toBe(true);
    expect(argb(ws.getCell(`${col('type')}6`))).toBe('FFEDEDED');
    expect(ws.getCell(`${col('type')}6`).dataValidation?.type).toBeUndefined();
    expect(ws.getCell(`${rev}6`).value).toMatchObject({
      formula: `${col('serviceRevenue')}6+${col('partsRevenue')}6`,
    });
    expect(ws.getCell(`${col('completedDate')}6`).value).toBe('10/12/2026');
    expect(ws.getCell(`${col('customerGroup')}6`).value).toBe('—');
    expect(ws.getRow(6).outlineLevel ?? 0).toBe(0);
    // Dòng 7 là phiếu PT-001, dòng 8 là dòng trống; cả hai là cấp 2 dưới PDV.
    expect(ws.getCell(`${col('caseCode')}7`).value).toBe('GR-PDV-001');
    expect(ws.getCell(`${col('voucherCode')}7`).value).toBe('PT-001');
    expect(ws.getCell(`${col('type')}7`).value).toBe('Thu');
    expect(ws.getCell(`${col('rowKey')}8`).value).toBe(2);
    expect(ws.getCell(`${col('caseCode')}9`).value).toBeNull();
    expect(ws.getRow(7).outlineLevel).toBe(1);
    expect(ws.getRow(8).outlineLevel).toBe(1);
    expect(ws.properties.outlineProperties).toMatchObject({
      summaryBelow: false,
    });
    expect(ws.getColumn(col('rowKey')).hidden).toBe(true);
    expect(argb(ws.getCell(`${col('caseCode')}7`))).toBe('FFEDEDED');
    expect(argb(ws.getCell(`${col('type')}7`))).toBeUndefined();
    const meta = wb.getWorksheet(GARAGE_RECON_META_SHEET)!;
    expect(meta.state).toBe('veryHidden');
    expect(meta.getCell('A1').value).toBe('batch-1');
    expect(wb.getWorksheet(GARAGE_RECON_LIST_SHEET)!.state).toBe('hidden');
    expect(ws.getCell(`${col('type')}20`).dataValidation).toMatchObject({
      type: 'list',
      formulae: ['loai'],
    });
  });

  it('tách vùng: tiêu đề điền hổ phách, vùng xem màu nhóm + ghi chú Chỉ xem, viền dày phân cách, gom nhóm cột', async () => {
    const { sheet } = buildGarageReconSnapshot({
      cases: [reconCase()],
      vouchers: [],
    });
    const wb = await load(
      await buildGarageReconWorkbook({ batchId: 'b', rows: sheet }),
    );
    const ws = wb.getWorksheet(GARAGE_RECON_SHEET)!;
    expect(argb(ws.getCell(`${col('type')}4`))).toBe(
      GARAGE_RECON_ZONE_COLORS.fillHeader,
    );
    expect(argb(ws.getCell(`${col('revenue')}4`))).toBe('FF065F46');
    expect(noteText(ws.getCell(`${col('revenue')}4`).note)).toMatch(/^Chỉ xem/);
    expect(ws.getCell(`${col('linkedInvoices')}6`).border?.left?.style).toBe(
      'medium',
    );
    expect(ws.getColumn(col('serviceRevenue')).outlineLevel).toBe(1);
    expect(ws.getColumn(col('type')).outlineLevel ?? 0).toBe(0);
  });

  it('header: cột bắt buộc có (*), cột điền có ghi chú; hàng 5 là ví dụ; cố định 4 hàng và 2 cột', async () => {
    const { sheet } = buildGarageReconSnapshot({
      cases: [reconCase()],
      vouchers: [],
    });
    const wb = await load(
      await buildGarageReconWorkbook({ batchId: 'b', rows: sheet }),
    );
    const ws = wb.getWorksheet(GARAGE_RECON_SHEET)!;
    const header = (key: GarageReconColumnKey) => ws.getCell(`${col(key)}4`);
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
    expect(ws.getCell(`${col('rowKey')}5`).value).toBe(
      GARAGE_RECON_EXAMPLE_KEY,
    );
    expect(ws.getCell(`${col('type')}5`).value).toBe('Thu');
    expect(ws.getCell(`${col('note')}5`).font?.italic).toBe(true);
    expect(ws.views[0]).toMatchObject({
      state: 'frozen',
      xSplit: 2,
      ySplit: 4,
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
