import JSZip from 'jszip';

import type { SpreadsheetSheetData } from '../types/spreadsheet-sheet.types';
import { buildSpreadsheetWorkbookBuffer } from './spreadsheet-xlsx.engine';

const sheet = (extra: Partial<SpreadsheetSheetData>): SpreadsheetSheetData =>
  ({
    id: 's1',
    name: 'Đối soát',
    rowCount: 10,
    colCount: 4,
    cells: {
      B2: { raw: 'Số tiền' },
      C2: { raw: 'Kết luận' },
      B3: { raw: '1080000' },
      C3: { raw: 'Khớp đủ' },
      B4: { raw: '5' },
      C4: { raw: 'A & B' },
    },
    filterRow: 1,
    filterRowEnd: 3,
    filterColRange: [1, 2],
    ...extra,
  }) as SpreadsheetSheetData;

async function sheetXml(data: SpreadsheetSheetData): Promise<string> {
  const zip = await JSZip.loadAsync(
    await buildSpreadsheetWorkbookBuffer([data]),
  );
  return zip.file('xl/worksheets/sheet1.xml')!.async('string');
}

describe('writeColumnFilters', () => {
  it('ghi điều kiện lọc, số thứ tự cột tính từ đầu vùng lọc', async () => {
    const xml = await sheetXml(
      sheet({
        columnFilters: { '1': ['1.080.000'], '2': ['A & B', ''] },
        hiddenRows: [2],
      }),
    );
    expect(xml).toContain(
      '<autoFilter ref="B2:C4"><filterColumn colId="0"><filters><filter val="1.080.000"/><filter val="1,080,000"/><filter val="1080000"/></filters></filterColumn>',
    );
    expect(xml).toContain(
      '<filterColumn colId="1"><filters blank="1"><filter val="A &amp; B"/></filters></filterColumn></autoFilter>',
    );
    expect(xml).toMatch(/<row r="3"[^>]*hidden="1"/);
  });

  it('không có điều kiện, hoặc cột ngoài vùng lọc, thì chỉ có vùng lọc', async () => {
    const cases: SpreadsheetSheetData['columnFilters'][] = [
      undefined,
      {},
      { '3': ['x'] },
    ];
    for (const columnFilters of cases) {
      const xml = await sheetXml(sheet({ columnFilters }));
      expect(xml).toContain('<autoFilter ref="B2:C4"/>');
      expect(xml).not.toContain('filterColumn');
    }
  });
});
