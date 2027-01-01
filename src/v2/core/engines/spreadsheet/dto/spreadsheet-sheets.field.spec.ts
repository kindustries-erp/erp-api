import { ValidationPipe } from '@nestjs/common';
import { IsArray } from 'class-validator';
import { SpreadsheetSheetDto } from './spreadsheet-sheet.dto';
import { SpreadsheetSheetsField } from './spreadsheet-sheets.field';

class BodyDto {
  @IsArray()
  @SpreadsheetSheetsField()
  sheets: SpreadsheetSheetDto[];
}

const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});
const run = (sheets: unknown): Promise<BodyDto> =>
  pipe.transform({ sheets }, { type: 'body', metatype: BodyDto });
const sheet = (cells: unknown) => ({
  id: 's1',
  name: 'Sheet1',
  rowCount: 50,
  colCount: 20,
  cells,
});

describe('SpreadsheetSheetsField', () => {
  it('giữ nguyên ô của từng sheet', async () => {
    const [a, b] = [
      { A1: { raw: '1', style: { bold: true } } },
      { B2: { raw: '=A1' } },
    ];
    const { sheets } = await run([sheet(a), sheet(b)]);
    expect(sheets[0]).toBeInstanceOf(SpreadsheetSheetDto);
    expect(sheets.map((s) => s.cells)).toEqual([a, b]);
  });

  it('vẫn chặn sheet thiếu ô, ô sai kiểu, ghi chú sai và trường lạ', async () => {
    const missing = { ...sheet({}), cells: undefined };
    for (const bad of [
      [missing],
      [sheet('x')],
      [sheet({ A1: { raw: '', note: 5 } })],
      [{ ...sheet({}), extra: 1 }],
      [null],
      'x',
    ]) {
      await expect(run(bad)).rejects.toThrow();
    }
  });

  it('200.000 ô không bị chậm theo bình phương', async () => {
    const cells = Object.fromEntries(
      Array.from({ length: 200_000 }, (_, i) => [`A${i}`, { raw: 'x' }]),
    );
    const start = Date.now();
    await run([sheet(cells)]);
    expect(Date.now() - start).toBeLessThan(5000);
  }, 30_000);
});
