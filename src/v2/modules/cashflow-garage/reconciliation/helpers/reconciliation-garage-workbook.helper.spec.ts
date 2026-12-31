import * as ExcelJS from 'exceljs';

import {
  reconCase,
  reconEmptyWork,
  reconPnl,
  reconVoucher,
} from '../testing/reconciliation-garage.fixtures';
import {
  RECONCILIATION_GARAGE_LIST_SHEET,
  RECONCILIATION_GARAGE_META_SHEET,
  RECONCILIATION_GARAGE_SHEET,
  RECONCILIATION_GARAGE_ZONE_COLORS,
  reconciliationGarageColumnLetter as col,
  type ReconciliationGarageColumnKey,
} from './reconciliation-garage-columns';
import {
  RECONCILIATION_GARAGE_COLUMN_NOTES,
  RECONCILIATION_GARAGE_EXAMPLE_KEY,
  RECONCILIATION_GARAGE_REQUIRED_KEYS,
} from './reconciliation-garage-guide';
import { buildReconciliationGarageSnapshot } from './reconciliation-garage-snapshot.helper';
import {
  RECONCILIATION_GARAGE_FILL_ZONE_LABEL,
  RECONCILIATION_GARAGE_VIEW_ZONE_LABEL,
  buildReconciliationGarageWorkbook,
  reconciliationGarageValidation,
} from './reconciliation-garage-workbook.helper';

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

describe('buildReconciliationGarageWorkbook', () => {
  it('layout Chi tiết trong kỳ: vùng điền ở đầu, dòng tổng, nhãn vùng, PDV rồi phiếu (cấp 2), 1 dòng trống', async () => {
    const { sheet } = buildReconciliationGarageSnapshot({
      cases: [reconCase()],
      vouchers: [reconVoucher()],
      pnl: new Map([['c1', reconPnl()]]),
    });
    const wb = await load(
      await buildReconciliationGarageWorkbook({
        batchId: 'batch-1',
        rows: sheet,
        work: reconEmptyWork(),
      }),
    );
    const ws = wb.getWorksheet(RECONCILIATION_GARAGE_SHEET)!;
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
    expect(ws.getCell('A3').value).toBe(RECONCILIATION_GARAGE_FILL_ZONE_LABEL);
    expect(ws.getCell(`${col('linkedInvoices')}3`).value).toBe(
      RECONCILIATION_GARAGE_VIEW_ZONE_LABEL,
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
    const meta = wb.getWorksheet(RECONCILIATION_GARAGE_META_SHEET)!;
    expect(meta.state).toBe('veryHidden');
    expect(meta.getCell('A1').value).toBe('batch-1');
    expect(wb.getWorksheet(RECONCILIATION_GARAGE_LIST_SHEET)!.state).toBe(
      'hidden',
    );
    expect(ws.getCell(`${col('type')}20`).dataValidation).toMatchObject({
      type: 'list',
      formulae: ['loai'],
    });
  });

  it('tách vùng: tiêu đề điền hổ phách, vùng xem màu nhóm + ghi chú Chỉ xem, viền dày phân cách, gom nhóm cột', async () => {
    const { sheet } = buildReconciliationGarageSnapshot({
      cases: [reconCase()],
      vouchers: [],
    });
    const wb = await load(
      await buildReconciliationGarageWorkbook({
        batchId: 'b',
        rows: sheet,
        work: reconEmptyWork(),
      }),
    );
    const ws = wb.getWorksheet(RECONCILIATION_GARAGE_SHEET)!;
    expect(argb(ws.getCell(`${col('type')}4`))).toBe(
      RECONCILIATION_GARAGE_ZONE_COLORS.fillHeader,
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
    const { sheet } = buildReconciliationGarageSnapshot({
      cases: [reconCase()],
      vouchers: [],
    });
    const wb = await load(
      await buildReconciliationGarageWorkbook({
        batchId: 'b',
        rows: sheet,
        work: reconEmptyWork(),
      }),
    );
    const ws = wb.getWorksheet(RECONCILIATION_GARAGE_SHEET)!;
    const header = (key: ReconciliationGarageColumnKey) =>
      ws.getCell(`${col(key)}4`);
    for (const key of RECONCILIATION_GARAGE_REQUIRED_KEYS) {
      expect(header(key).value as string).toMatch(/ \(\*\)$/);
    }
    expect(header('partner').value).toBe('Đối tượng');
    expect(header('status').value).toBe('Trạng thái');
    for (const key of Object.keys(RECONCILIATION_GARAGE_COLUMN_NOTES)) {
      expect(noteText(header(key as ReconciliationGarageColumnKey).note)).toBe(
        RECONCILIATION_GARAGE_COLUMN_NOTES[
          key as ReconciliationGarageColumnKey
        ],
      );
    }
    expect(ws.getCell(`${col('rowKey')}5`).value).toBe(
      RECONCILIATION_GARAGE_EXAMPLE_KEY,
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
    expect(reconciliationGarageValidation('content', 7)?.formulae).toEqual([
      `IF($${col('type')}7="Chi",noi_dung_chi,noi_dung_thu)`,
    ]);
    expect(reconciliationGarageValidation('amount', 2)).toMatchObject({
      type: 'decimal',
      operator: 'greaterThan',
    });
    expect(reconciliationGarageValidation('caseCode', 2)).toBeNull();
    expect(reconciliationGarageValidation('partner', 2)).toBeNull();
  });
});
