import * as ExcelJS from 'exceljs';

import { SpreadsheetCellFormat } from '@/v2/core/engines/spreadsheet';
import { SpreadsheetPersonalExportService } from './spreadsheet-personal-export.service';

describe('SpreadsheetPersonalExportService', () => {
  const service = new SpreadsheetPersonalExportService();

  it('delegates workbook building to spreadsheet-core engine', async () => {
    const buffer = await service.buildWorkbookBuffer([
      {
        id: 's1',
        name: 'Chi phí',
        rowCount: 10,
        colCount: 5,
        cells: {
          A1: { raw: '1000', style: { format: SpreadsheetCellFormat.NUMBER } },
          A2: { raw: '=A1*2' },
        },
      },
    ]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    const ws = wb.getWorksheet('Chi phí');
    expect(ws?.getCell('A1').value).toBe(1000);
    expect(ws?.getCell('A2').value).toMatchObject({ formula: 'A1*2' });
    expect(wb.creator).toBe('ERP Spreadsheet Personal');
  });

  it('delegates sheet-name sanitizing with dedupe', () => {
    const used = new Set<string>();
    const first = service.sanitizeSheetName('A/B', used);
    const second = service.sanitizeSheetName('A/B', used);
    expect(first).not.toContain('/');
    expect(second).not.toBe(first);
  });
});
