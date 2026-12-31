import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import {
  SpreadsheetCellStyleDto,
  SpreadsheetSheetDto,
} from './spreadsheet-sheet.dto';

const baseSheet = {
  id: 's1',
  name: 'Sheet1',
  rowCount: 50,
  colCount: 20,
  cells: {},
};

describe('spreadsheet-sheet.dto', () => {
  it('accepts enum values that match stored JSON strings', () => {
    const dto = plainToInstance(SpreadsheetCellStyleDto, {
      align: 'center',
      verticalAlign: 'middle',
      format: 'currency_vnd',
      strike: true,
      border: { top: { style: 'thin' } },
    });
    expect(validateSync(dto)).toHaveLength(0);
  });

  it('rejects values outside the enums', () => {
    const dto = plainToInstance(SpreadsheetCellStyleDto, {
      align: 'justify',
      format: 'money',
      border: { top: { style: 'dotted' } },
    });
    const props = validateSync(dto).map((e) => e.property);
    expect(props).toEqual(
      expect.arrayContaining(['align', 'format', 'border']),
    );
  });

  it('accepts freezeCol within limit and rejects above it', () => {
    const ok = plainToInstance(SpreadsheetSheetDto, {
      ...baseSheet,
      freezeCol: 2,
    });
    expect(validateSync(ok)).toHaveLength(0);
    const bad = plainToInstance(SpreadsheetSheetDto, {
      ...baseSheet,
      freezeCol: 99,
    });
    expect(validateSync(bad).map((e) => e.property)).toContain('freezeCol');
  });
  it('nhận vùng lọc web gửi lên, kể cả null; từ chối vùng sai', () => {
    const check = (more: object) =>
      validateSync(
        plainToInstance(SpreadsheetSheetDto, { ...baseSheet, ...more }),
        {
          whitelist: true,
          forbidNonWhitelisted: true,
        },
      ).map((e) => e.property);
    expect(
      check({ filterRow: 0, filterRowEnd: 4, filterColRange: [1, 3] }),
    ).toEqual([]);
    expect(
      check({ filterRow: null, filterRowEnd: null, filterColRange: null }),
    ).toEqual([]);
    expect(check({ filterRowEnd: -1, filterColRange: [1] })).toEqual([
      'filterRowEnd',
      'filterColRange',
    ]);
  });
  it('validates hidden rows/cols, merges and note length', () => {
    const ok = plainToInstance(SpreadsheetSheetDto, {
      ...baseSheet,
      hiddenRows: [1, 3],
      hiddenCols: [0],
      merges: [{ row: 0, col: 0, rowSpan: 2, colSpan: 3 }],
      cells: { A1: { raw: 'x', note: 'ghi chú' } },
    });
    expect(validateSync(ok)).toHaveLength(0);
    const bad = plainToInstance(SpreadsheetSheetDto, {
      ...baseSheet,
      hiddenRows: [-1],
      hiddenCols: [99],
      merges: [{ row: 0, col: 0, rowSpan: 0, colSpan: 1 }],
      cells: { A1: { raw: 'x', note: 'a'.repeat(1001) } },
    });
    expect(validateSync(bad).map((e) => e.property)).toEqual(
      expect.arrayContaining(['hiddenRows', 'hiddenCols', 'merges', 'cells']),
    );
  });
});
