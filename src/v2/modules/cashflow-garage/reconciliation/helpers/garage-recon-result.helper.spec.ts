import * as ExcelJS from 'exceljs';

import type { GarageReconChange } from './garage-recon-changes.helper';
import {
  GARAGE_RECON_COLUMNS,
  GARAGE_RECON_SHEET,
} from './garage-recon-columns';
import { GARAGE_RECON_INVOICE_SHEET } from './garage-recon-invoice-sheet.helper';
import {
  buildGarageReconResultWorkbook,
  garageReconResultFileName,
  garageReconResultLabel,
  type GarageReconResultChange,
} from './garage-recon-result.helper';
import type {
  GarageReconReview,
  GarageReconReviewRow,
} from './garage-recon-review.types';

const row = (over: Partial<GarageReconReviewRow>): GarageReconReviewRow => ({
  id: 'RECON:5',
  sheet: 'RECON',
  rowNumber: 5,
  status: 'UNCHANGED',
  changeIds: [],
  cells: {},
  current: null,
  messages: [],
  ...over,
});

const change = (
  id: string,
  over: Partial<GarageReconResultChange> = {},
): GarageReconResultChange =>
  ({
    id,
    kind: 'CREATE',
    groupId: 'c1',
    draft: { managementCode: null },
    managementId: null,
    ...over,
  }) as unknown as GarageReconResultChange;

describe('garageReconResultLabel', () => {
  const byId = new Map<string, GarageReconResultChange>([
    ['a', change('a', { applied: true })],
    ['b', change('b', { applied: false })],
    [
      'w',
      change('w', {
        applied: true,
        draft: { managementCode: 'BNK-404' } as GarageReconChange['draft'],
      }),
    ],
    ['l', change('l', { kind: 'LINK_ADD', applied: true, managementId: 'm1' })],
  ]);

  it.each([
    [row({ status: 'CREATE', changeIds: ['a'] }), 'Đã áp dụng'],
    [row({ status: 'LINK', changeIds: ['l'] }), 'Đã áp dụng'],
    [
      row({ status: 'WARNING', changeIds: ['w'] }),
      'Đã áp dụng, không gắn sao kê',
    ],
    [row({ status: 'CREATE', changeIds: ['b'] }), 'Bỏ qua'],
    [row({ status: 'WARNING', changeIds: ['b'] }), 'Bỏ qua'],
    [
      row({
        status: 'ERROR',
        messages: [
          { level: 'ERROR', text: 'Thiếu ngày', hint: null },
          { level: 'WARNING', text: 'x', hint: null },
          { level: 'ERROR', text: 'Sai số tiền', hint: null },
        ],
      }),
      'Lỗi: Thiếu ngày; Sai số tiền',
    ],
    [row({ status: 'MISMATCH' }), 'Chỉ xem'],
    [row({ status: 'UNCHANGED' }), 'Không đổi'],
  ])('%#: %s', (r, expected) => {
    expect(garageReconResultLabel(r, byId)).toBe(expected);
  });
});

describe('buildGarageReconResultWorkbook', () => {
  it('thêm cột Kết quả cuối hai sheet, ghi đúng dòng và đúng sheet', async () => {
    const wb = new ExcelJS.Workbook();
    const recon = wb.addWorksheet(GARAGE_RECON_SHEET);
    recon.getCell('A1').value = 'Tổng';
    GARAGE_RECON_COLUMNS.forEach((c, i) => {
      recon.getRow(4).getCell(i + 1).value = c.header;
    });
    recon.getRow(5).getCell(1).value = 'x';
    const invoice = wb.addWorksheet(GARAGE_RECON_INVOICE_SHEET);
    invoice.getRow(1).getCell(1).value = 'Mã PDV';
    invoice.getRow(1).getCell(2).value = 'Số HĐ';
    const review = {
      groups: [
        {
          rows: [
            row({ status: 'CREATE', changeIds: ['a'] }),
            row({ id: 'RECON:6', rowNumber: 6 }),
            row({
              id: 'INVOICE:5',
              sheet: 'INVOICE',
              status: 'CREATE',
              changeIds: ['b'],
            }),
            row({ id: 'missing:x', rowNumber: null, status: 'MISSING' }),
          ],
        },
      ],
    } as unknown as GarageReconReview;
    const out = await buildGarageReconResultWorkbook(
      Buffer.from(await wb.xlsx.writeBuffer()),
      review,
      [change('a', { applied: true }), change('b', { applied: false })],
    );
    const read = new ExcelJS.Workbook();
    await read.xlsx.load(out as unknown as ArrayBuffer);
    const r = read.getWorksheet(GARAGE_RECON_SHEET)!;
    const col = GARAGE_RECON_COLUMNS.length + 1;
    expect(r.getRow(4).getCell(col).value).toBe('Kết quả');
    expect(r.getRow(5).getCell(col).value).toBe('Đã áp dụng');
    expect(r.getRow(6).getCell(col).value).toBe('Không đổi');
    const i = read.getWorksheet(GARAGE_RECON_INVOICE_SHEET)!;
    expect(i.getRow(1).getCell(3).value).toBe('Kết quả');
    expect(i.getRow(5).getCell(3).value).toBe('Bỏ qua');
  });

  it('tên file kết quả', () => {
    expect(garageReconResultFileName('doi-chieu-12.xlsx')).toBe(
      'doi-chieu-12-ket-qua.xlsx',
    );
    expect(garageReconResultFileName(null)).toBe('doi-chieu-ket-qua.xlsx');
  });
});
