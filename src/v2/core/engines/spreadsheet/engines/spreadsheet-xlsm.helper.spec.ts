import * as ExcelJS from 'exceljs';
import JSZip from 'jszip';

import { SpreadsheetExportFormat } from '../enums/spreadsheet-style.enum';
import type { SpreadsheetSheetData } from '../types/spreadsheet-sheet.types';
import { buildSpreadsheetWorkbookBuffer } from './spreadsheet-xlsx.engine';

const SHEETS = [
  {
    id: 's1',
    name: 'Một',
    rowCount: 5,
    colCount: 2,
    cells: { A1: { raw: '2' }, B1: { raw: '=A1*2' } },
    freezeRow: 1,
  },
  { id: 's2', name: 'Hai', rowCount: 5, colCount: 2, cells: {} },
] as SpreadsheetSheetData[];

const build = (format?: SpreadsheetExportFormat) =>
  buildSpreadsheetWorkbookBuffer(SHEETS, 'test', format);

describe('xuất .xlsm', () => {
  it('đủ khối macro, content type, quan hệ và mã module', async () => {
    const zip = await JSZip.loadAsync(
      await build(SpreadsheetExportFormat.XLSM),
    );
    const text = (path: string) => zip.file(path)!.async('string');

    const vba = await zip.file('xl/vbaProject.bin')!.async('nodebuffer');
    expect(vba.subarray(0, 8).toString('hex')).toBe('d0cf11e0a1b11ae1');

    const types = await text('[Content_Types].xml');
    expect(types).toContain(
      'application/vnd.ms-excel.sheet.macroEnabled.main+xml',
    );
    expect(types).toContain('application/vnd.ms-office.vbaProject');
    expect(await text('xl/_rels/workbook.xml.rels')).toContain(
      'Target="vbaProject.bin"',
    );

    const workbook = await text('xl/workbook.xml');
    expect(workbook).toMatch(/<workbookPr codeName="ThisWorkbook"/);
    expect(workbook).toContain(
      '</sheets><definedNames><definedName name="ERP_HIGHLIGHT">TRUE</definedName></definedNames>',
    );
    expect(await text('xl/worksheets/sheet1.xml')).toContain(
      '<sheetPr codeName="Sheet1"/>',
    );
  });

  it('mọi sheet có tô sáng, công thức và cố định giữ nguyên', async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(
      (await build(SpreadsheetExportFormat.XLSM)) as unknown as ArrayBuffer,
    );
    const first = wb.getWorksheet('Một')!;
    expect(first.getCell('B1').value).toMatchObject({ formula: 'A1*2' });
    expect(first.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 });
    for (const ws of wb.worksheets) {
      const rules = (
        ws as unknown as {
          conditionalFormattings: { rules: { formulae: string[] }[] }[];
        }
      ).conditionalFormattings;
      expect(rules[0].rules[0].formulae[0]).toContain('ERP_HIGHLIGHT');
    }
  });

  it('mặc định là .xlsx, không có macro', async () => {
    const zip = await JSZip.loadAsync(await build());
    expect(zip.file('xl/vbaProject.bin')).toBeNull();
    expect(await zip.file('xl/workbook.xml')!.async('string')).not.toContain(
      'ERP_HIGHLIGHT',
    );
  });
});
