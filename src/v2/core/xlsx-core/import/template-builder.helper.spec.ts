import * as ExcelJS from 'exceljs';

import {
  IMPORT_TEMPLATE_LIST_SHEET,
  buildImportTemplate,
} from './template-builder.helper';
import { parseImportRows } from './row-parser.helper';
import { ImportSchema } from './xlsx-import.types';

type Row = { sku: string; qty: number; kind: string; notes: string };

const schema: ImportSchema<Row> = {
  sheetName: 'Template',
  columns: [
    {
      key: 'sku',
      header: 'Mã linh kiện',
      type: 'string',
      required: true,
      example: 'VT-A',
      note: 'Mã SKU',
    },
    {
      key: 'qty',
      header: 'Số lượng',
      type: 'number',
      required: true,
      example: 10,
    },
    {
      key: 'kind',
      header: 'Loại',
      type: 'enum',
      enumValues: ['VT', 'BTP'],
      example: 'VT',
    },
    { key: 'notes', header: 'Ghi chú', type: 'string', width: 30 },
  ],
};

async function load(buffer: Buffer): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  return wb;
}

describe('template-builder.helper', () => {
  it('header có (*), in đậm, cố định dòng đầu, ghi chú và độ rộng', async () => {
    const wb = await load(await buildImportTemplate(schema));
    const ws = wb.getWorksheet('Template')!;
    expect(ws.getRow(1).values).toEqual([
      undefined,
      'Mã linh kiện (*)',
      'Số lượng (*)',
      'Loại',
      'Ghi chú',
    ]);
    expect(ws.getRow(1).font?.bold).toBe(true);
    expect(ws.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 });
    expect(ws.getColumn(4).width).toBe(30);
    expect(ws.getCell('A1').note).toBeDefined();
  });

  it('dòng ví dụ lấy từ example và parse lại được bằng chính schema', async () => {
    const wb = await load(await buildImportTemplate(schema));
    const ws = wb.getWorksheet('Template')!;
    expect(ws.getRow(2).values).toEqual([undefined, 'VT-A', 10, 'VT']);
    const parsed = parseImportRows(ws, schema);
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows[0].data).toMatchObject({
      sku: 'VT-A',
      qty: 10,
      kind: 'VT',
    });
  });

  it('dropdown enum qua sheet ẩn', async () => {
    const wb = await load(
      await buildImportTemplate(schema, { validationRows: 5 }),
    );
    const lists = wb.getWorksheet(IMPORT_TEMPLATE_LIST_SHEET)!;
    expect(lists.state).toBe('veryHidden');
    expect([lists.getCell('A1').value, lists.getCell('A2').value]).toEqual([
      'VT',
      'BTP',
    ]);
    const dv = wb.getWorksheet('Template')!.getCell('C3').dataValidation;
    expect(dv).toMatchObject({
      type: 'list',
      formulae: [`'${IMPORT_TEMPLATE_LIST_SHEET}'!$A$1:$A$2`],
    });
  });

  it('exampleRows ghi đè và thêm sheet tra cứu', async () => {
    const buffer = await buildImportTemplate(schema, {
      sheetName: 'Nhập',
      exampleRows: [
        { sku: 'X', qty: 1 },
        { sku: 'Y', qty: 2 },
      ],
      referenceSheets: [
        {
          name: 'Danh sách linh kiện',
          columns: [{ header: 'SKU' }, { header: 'Tên' }],
          rows: [['X', 'Ốc']],
        },
      ],
    });
    const wb = await load(buffer);
    // rowCount tính cả các ô chỉ có dropdown; actualRowCount chỉ đếm dòng có dữ liệu.
    expect(wb.getWorksheet('Nhập')!.actualRowCount).toBe(3);
    const ref = wb.getWorksheet('Danh sách linh kiện')!;
    expect(ref.getRow(2).values).toEqual([undefined, 'X', 'Ốc']);
    expect(ref.autoFilter).toBe('A1:B1');
  });
});

describe('buildImportTemplate decorate', () => {
  it('cho phép chỉnh workbook sau khi dựng', async () => {
    const buffer = await buildImportTemplate<{ a: string }>(
      { columns: [{ key: 'a', header: 'A', type: 'string' }] },
      {
        decorate: (wb, ws) => {
          wb.addWorksheet('_ma', { state: 'veryHidden' }).getCell('A1').value =
            'x';
          ws.getColumn(1).hidden = true;
        },
      },
    );
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    expect(wb.getWorksheet('_ma')?.getCell('A1').value).toBe('x');
    expect(wb.worksheets[0].getColumn(1).hidden).toBe(true);
  });
});
