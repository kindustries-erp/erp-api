import * as ExcelJS from 'exceljs';
import JSZip from 'jszip';
import {
  SpreadsheetBorderLineStyle,
  SpreadsheetCellAlign,
  SpreadsheetCellFormat,
} from '../enums/spreadsheet-style.enum';
import {
  buildSpreadsheetWorkbookBuffer,
  resolveSpreadsheetCellValue,
  sanitizeSpreadsheetSheetName,
} from './spreadsheet-xlsx.engine';

async function load(buffer: Buffer): Promise<ExcelJS.Worksheet> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  return wb.worksheets[0];
}

describe('spreadsheet-xlsx.engine', () => {
  it('xuất bộ lọc đúng vùng đã chọn', async () => {
    const ws = await load(
      await buildSpreadsheetWorkbookBuffer([
        {
          id: 's1',
          name: 'Lọc',
          rowCount: 50,
          colCount: 10,
          filterRow: 1,
          filterRowEnd: 4,
          filterColRange: [1, 2],
          cells: { B2: { raw: 'Mã' }, B9: { raw: 'ngoài vùng' } },
        },
      ]),
    );
    expect(ws.autoFilter).toBe('B2:C5');
  });

  it('preserves formulas, styles, borders, numFmt, freeze and autoFilter', async () => {
    const buffer = await buildSpreadsheetWorkbookBuffer([
      {
        id: 's1',
        name: 'Chi phí: 2026/Q4',
        rowCount: 50,
        colCount: 10,
        colWidths: { '0': 150, '1': 120 },
        freezeRow: 1,
        freezeCol: 1,
        filterRow: 0,
        cells: {
          A1: {
            raw: 'Hạng mục',
            style: {
              bold: true,
              bg: '#f3f4f6',
              border: {
                bottom: {
                  style: SpreadsheetBorderLineStyle.MEDIUM,
                  color: '#111827',
                },
              },
            },
          },
          B1: {
            raw: 'Số tiền',
            style: { bold: true, align: SpreadsheetCellAlign.RIGHT },
          },
          A2: { raw: 'Thuê văn phòng', style: { strike: true } },
          B2: {
            raw: '15000000',
            style: { format: SpreadsheetCellFormat.CURRENCY_VND },
          },
          B3: {
            raw: '=SUM(B2:B2)',
            style: { bold: true, format: SpreadsheetCellFormat.CURRENCY_VND },
          },
        },
      },
    ]);

    const ws = await load(buffer);
    expect(ws.name).toBe('Chi phí_ 2026_Q4');
    expect(ws.getCell('A1').font?.bold).toBe(true);
    expect(ws.getCell('A1').border?.bottom?.style).toBe('medium');
    expect(ws.getCell('A2').font?.strike).toBe(true);
    expect(ws.getCell('B2').value).toBe(15000000);
    expect(ws.getCell('B2').numFmt).toBe('#,##0" ₫"');
    expect((ws.getCell('B3').value as { formula?: string }).formula).toBe(
      'SUM(B2:B2)',
    );
    expect(ws.views[0]).toMatchObject({
      state: 'frozen',
      ySplit: 1,
      xSplit: 1,
    });
    expect(ws.autoFilter).toBeDefined();
  });

  it('asks Excel to calculate formulas when the file is opened', async () => {
    const buffer = await buildSpreadsheetWorkbookBuffer([]);
    // ExcelJS không đọc lại cờ này nên xem thẳng trong file.
    const zip = await JSZip.loadAsync(buffer);
    const xml = await zip.file('xl/workbook.xml')!.async('string');
    expect(xml).toMatch(/<calcPr[^>]*fullCalcOnLoad="1"/);
  });

  it('creates an empty sheet when no sheets are given', async () => {
    const ws = await load(await buildSpreadsheetWorkbookBuffer([]));
    expect(ws.name).toBe('Sheet1');
  });

  it('deduplicates sanitized sheet names', () => {
    const used = new Set<string>();
    expect(sanitizeSpreadsheetSheetName('Data/1', used)).toBe('Data_1');
    expect(sanitizeSpreadsheetSheetName('Data:1', used)).toBe('Data_1_2');
  });

  it('resolves raw cell values', () => {
    expect(resolveSpreadsheetCellValue('=A1+1')).toEqual({ formula: 'A1+1' });
    expect(resolveSpreadsheetCellValue("'007")).toBe('007');
    expect(resolveSpreadsheetCellValue('-12.5')).toBe(-12.5);
    expect(resolveSpreadsheetCellValue('1.234,5')).toBe('1.234,5');
  });
  it('writes hidden rows/cols, merged ranges and cell notes', async () => {
    const buffer = await buildSpreadsheetWorkbookBuffer([
      {
        id: 's1',
        name: 'Sheet1',
        rowCount: 20,
        colCount: 5,
        hiddenRows: [2],
        hiddenCols: [1],
        merges: [{ row: 0, col: 0, rowSpan: 2, colSpan: 2 }],
        cells: { A1: { raw: 'Tiêu đề', note: 'Ghi chú A1' } },
      },
    ]);
    const ws = await load(buffer);
    expect(ws.getRow(3).hidden).toBe(true);
    expect(ws.getColumn(2).hidden).toBe(true);
    expect(ws.getCell('B2').isMerged).toBe(true);
    expect(ws.getCell('B2').master.address).toBe('A1');
    const note = ws.getCell('A1').note;
    const text =
      typeof note === 'string'
        ? note
        : (note?.texts ?? []).map((t) => t.text).join('');
    expect(text).toBe('Ghi chú A1');
  });
});
