import { SpreadsheetCellFormat } from '@/v2/core/engines/spreadsheet';

import { SpreadsheetPersonalEntity } from '../entities';
import {
  toSpreadsheetEntityFields,
  toSpreadsheetResponseDto,
  toSpreadsheetSummaryDto,
} from './spreadsheet-personal.mapper';

describe('spreadsheet-personal.mapper', () => {
  const makeEntity = (
    overrides: Partial<SpreadsheetPersonalEntity> = {},
  ): SpreadsheetPersonalEntity => {
    const entity = new SpreadsheetPersonalEntity();
    entity.id = '11111111-1111-1111-1111-111111111111';
    entity.title = 'Bảng tính mẫu';
    entity.description = null;
    entity.activeSheetId = 'sheet-1';
    entity.sheets = [
      {
        id: 'sheet-1',
        name: 'Sheet1',
        rowCount: 50,
        colCount: 20,
        cells: {
          A1: {
            raw: '100',
            style: { bold: true, format: SpreadsheetCellFormat.CURRENCY_VND },
          },
          A2: { raw: '=A1*2' },
        },
      },
    ];
    entity.createdBy = '22222222-2222-2222-2222-222222222222';
    entity.extraData = {};
    entity.isDeleted = false;
    entity.createdAt = new Date('2026-12-09T00:00:00.000Z');
    entity.updatedAt = new Date('2026-12-09T00:00:00.000Z');
    return Object.assign(entity, overrides);
  };

  it('toSpreadsheetSummaryDto hides sheets payload and exposes sheetCount', () => {
    const dto = toSpreadsheetSummaryDto(makeEntity());
    expect(dto.id).toBe('11111111-1111-1111-1111-111111111111');
    expect(dto.sheetCount).toBe(1);
    expect(
      (dto as unknown as Record<string, unknown>).createdBy,
    ).toBeUndefined();
    expect((dto as unknown as Record<string, unknown>).sheets).toBeUndefined();
  });

  it('toSpreadsheetResponseDto maps sheets and extraData without leaking createdBy', () => {
    const dto = toSpreadsheetResponseDto(makeEntity());
    expect(dto.sheets).toHaveLength(1);
    expect(dto.sheets[0].cells.A1.style?.bold).toBe(true);
    expect(dto.extraData).toEqual({});
    expect(
      (dto as unknown as Record<string, unknown>).createdBy,
    ).toBeUndefined();
  });

  it('toSpreadsheetEntityFields omits undefined fields on partial update', () => {
    const fields = toSpreadsheetEntityFields({ title: '  Tên mới  ' });
    expect(fields).toEqual({ title: 'Tên mới' });
    expect('sheets' in fields).toBe(false);
    expect('description' in fields).toBe(false);
  });
});
