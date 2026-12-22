import * as ExcelJS from 'exceljs';

import { cellDisplayText, parseImportRows } from './row-parser.helper';
import { ImportErrorCode } from './xlsx-import.constants';
import { ImportSchema } from './xlsx-import.types';

type BomRow = {
  sku: string;
  qty: number;
  scrapRate: number | null;
  notes: string | null;
};

const schema: ImportSchema<BomRow> = {
  uniqueBy: ['sku'],
  columns: [
    {
      key: 'sku',
      header: 'Mã linh kiện',
      type: 'string',
      required: true,
      transform: (v) => String(v).toUpperCase(),
    },
    {
      key: 'qty',
      header: 'Số lượng',
      type: 'number',
      required: true,
      min: 0.0001,
    },
    {
      key: 'scrapRate',
      header: 'Hao hụt %',
      type: 'number',
      validate: (v, row) =>
        v !== null && Number(v) > 50 && row.qty! < 10
          ? 'hao hụt quá lớn'
          : null,
    },
    { key: 'notes', header: 'Ghi chú', type: 'string' },
  ],
};

function sheetOf(rows: unknown[][]): ExcelJS.Worksheet {
  const ws = new ExcelJS.Workbook().addWorksheet('Template');
  rows.forEach((r) => ws.addRow(r));
  return ws;
}

describe('row-parser.helper', () => {
  it('đọc dòng hợp lệ, bỏ dòng trống, cột tùy chọn trống thành null', () => {
    const ws = sheetOf([
      ['Mã linh kiện (*)', 'Số lượng (*)', 'Hao hụt %', 'Ghi chú'],
      ['vt-a', '1.000', 2, 'ok'],
      [],
      ['vt-b', 5],
    ]);
    const res = parseImportRows(ws, schema);
    expect(res.errors).toEqual([]);
    expect(res.totalRows).toBe(2);
    expect(res.headerRow).toBe(1);
    expect(res.rows).toEqual([
      {
        rowNumber: 2,
        data: { sku: 'VT-A', qty: 1000, scrapRate: 2, notes: 'ok' },
      },
      {
        rowNumber: 4,
        data: { sku: 'VT-B', qty: 5, scrapRate: null, notes: null },
      },
    ]);
  });

  it('gom mọi lỗi trên nhiều dòng, không dừng ở lỗi đầu', () => {
    const ws = sheetOf([
      ['Mã linh kiện', 'Số lượng', 'Hao hụt %'],
      ['', 'abc'],
      ['VT-C', 0],
      ['VT-D', 2, 80],
      ['VT-E', 3],
    ]);
    const res = parseImportRows(ws, schema);
    expect(res.rows.map((r) => r.rowNumber)).toEqual([5]);
    expect(res.errors.map((e) => [e.row, e.column, e.code])).toEqual([
      [2, 'Mã linh kiện', ImportErrorCode.REQUIRED],
      [2, 'Số lượng', ImportErrorCode.INVALID_NUMBER],
      [3, 'Số lượng', ImportErrorCode.OUT_OF_RANGE],
      [4, 'Hao hụt %', ImportErrorCode.CUSTOM],
    ]);
    expect(res.errors[0].message).toContain('Dòng 2');
  });

  it('báo trùng theo uniqueBy (không phân biệt hoa thường)', () => {
    const ws = sheetOf([
      ['Mã linh kiện', 'Số lượng'],
      ['VT-A', 1],
      ['vt-a', 2],
    ]);
    const res = parseImportRows(ws, schema);
    expect(res.rows).toHaveLength(1);
    expect(res.errors).toEqual([
      expect.objectContaining({ row: 3, code: ImportErrorCode.DUPLICATE }),
    ]);
  });

  it('chặn khi vượt maxRows', () => {
    const ws = sheetOf([
      ['Mã linh kiện', 'Số lượng'],
      ['A', 1],
      ['B', 1],
      ['C', 1],
    ]);
    const res = parseImportRows(ws, { ...schema, maxRows: 2 });
    expect(res.rows).toHaveLength(2);
    expect(res.totalRows).toBe(2);
    expect(res.errors).toEqual([
      expect.objectContaining({ row: 4, code: ImportErrorCode.TOO_MANY_ROWS }),
    ]);
  });

  it('dừng tại dòng stopWhen', () => {
    const ws = sheetOf([
      ['Mã linh kiện', 'Số lượng'],
      ['A', 1],
      ['TỔNG PHÁT SINH', 9],
      ['B', 1],
    ]);
    const res = parseImportRows(ws, {
      ...schema,
      stopWhen: (raw) => typeof raw[1] === 'string' && raw[1].includes('TỔNG'),
    });
    expect(res.rows.map((r) => r.data.sku)).toEqual(['A']);
  });

  it('thiếu header bắt buộc hoặc không có dữ liệu', () => {
    const missing = parseImportRows(
      sheetOf([
        ['Mã linh kiện', 'Ghi chú'],
        ['A', 'x'],
      ]),
      schema,
    );
    expect(missing.errors).toEqual([
      expect.objectContaining({ code: ImportErrorCode.MISSING_HEADER }),
    ]);
    expect(missing.errors[0].message).toContain('"Số lượng"');

    const empty = parseImportRows(
      sheetOf([['Mã linh kiện', 'Số lượng']]),
      schema,
    );
    expect(empty.errors).toEqual([
      expect.objectContaining({ code: ImportErrorCode.NO_DATA }),
    ]);
  });

  it('cột onInvalid=warn: ô sai thành null, vào warnings, dòng vẫn hợp lệ', () => {
    type EmpRow = { name: string; cccd: string | null; born: Date | null };
    const warnSchema: ImportSchema<EmpRow> = {
      uniqueBy: ['cccd'],
      columns: [
        {
          key: 'name',
          header: 'Họ và tên',
          type: 'string',
          required: true,
          onInvalid: 'warn',
        },
        {
          key: 'cccd',
          header: 'Số CCCD',
          type: 'string',
          onInvalid: 'warn',
          validate: (v) =>
            /^\d{12}$/.test(String(v)) ? null : 'CCCD phải gồm 12 số',
        },
        { key: 'born', header: 'Ngày sinh', type: 'date', onInvalid: 'warn' },
      ],
    };
    const ws = sheetOf([
      ['Họ và tên', 'Số CCCD (đã đối chiếu)', 'Ngày sinh'],
      ['An', '[CẦN BỔ SUNG: CCCD]', 'không rõ'],
      ['', '012345678901', '01/01/2000'],
      ['Bình', '012345678901', '01/01/2000'],
    ]);
    const res = parseImportRows(ws, warnSchema);
    expect(res.rows.map((r) => r.rowNumber)).toEqual([2, 4]);
    expect(res.rows[0].data).toEqual({ name: 'An', cccd: null, born: null });
    expect(res.rows[0].invalid).toEqual({
      cccd: '[CẦN BỔ SUNG: CCCD]',
      born: 'không rõ',
    });
    expect(res.rows[1].invalid).toBeUndefined();
    expect(
      res.warnings.map((w) => [w.row, w.column, w.code, w.severity]),
    ).toEqual([
      [2, 'Số CCCD', ImportErrorCode.CUSTOM, 'warning'],
      [2, 'Ngày sinh', ImportErrorCode.INVALID_DATE, 'warning'],
    ]);
    // ô trống của cột bắt buộc vẫn là lỗi dù khai báo warn
    expect(res.errors).toEqual([
      expect.objectContaining({
        row: 3,
        code: ImportErrorCode.REQUIRED,
        severity: 'error',
      }),
    ]);
  });

  describe('overrides (sửa trên giao diện)', () => {
    const file = () =>
      sheetOf([
        ['Mã linh kiện', 'Số lượng', 'Ghi chú'],
        ['VT-A', 1],
        ['vt-a', 'abc'],
        ['VT-C', 3],
      ]);

    it('lỗi gắn key cột; lỗi trùng gắn cột uniqueBy', () => {
      const res = parseImportRows(
        sheetOf([
          ['Mã linh kiện', 'Số lượng'],
          ['A', 1],
          ['a', 2],
          ['B', 'x'],
        ]),
        schema,
      );
      expect(res.errors.map((e) => [e.row, e.key, e.column, e.code])).toEqual([
        [3, 'sku', 'Mã linh kiện', ImportErrorCode.DUPLICATE],
        [4, 'qty', 'Số lượng', ImportErrorCode.INVALID_NUMBER],
      ]);
    });

    it('vá ô thay giá trị file, kể cả cột không có trong file; ghi rawByRow', () => {
      const res = parseImportRows(file(), schema, {
        cells: { 3: { sku: 'VT-B', qty: '2' }, 4: { notes: 'thêm' } },
      });
      expect(res.errors).toEqual([]);
      expect(res.rows.map((r) => r.data)).toEqual([
        { sku: 'VT-A', qty: 1, scrapRate: null, notes: null },
        { sku: 'VT-B', qty: 2, scrapRate: null, notes: null },
        { sku: 'VT-C', qty: 3, scrapRate: null, notes: 'thêm' },
      ]);
      expect(res.rawByRow[3]).toEqual({
        sku: 'VT-B',
        qty: '2',
        scrapRate: '',
        notes: '',
      });
    });

    it('vá null = để trống (cột bắt buộc thì thành lỗi)', () => {
      const res = parseImportRows(file(), schema, {
        cells: { 2: { sku: null } },
      });
      expect(res.errors.map((e) => [e.row, e.code])).toEqual([
        [2, ImportErrorCode.REQUIRED],
        [3, ImportErrorCode.INVALID_NUMBER],
      ]);
    });

    it('bỏ qua dòng: không tính tổng, không kiểm trùng, trả skippedRows', () => {
      const res = parseImportRows(file(), schema, { skipRows: [3, 99] });
      expect(res.errors).toEqual([]);
      expect(res.totalRows).toBe(2);
      expect(res.skippedRows).toEqual([3]);
      expect(res.rawByRow[3]).toBeUndefined();
    });
  });

  it('cellDisplayText: ngày exceljs thành dd/MM/yyyy', () => {
    expect(cellDisplayText(new Date('2026-07-30T00:00:00Z'))).toBe(
      '30/07/2026',
    );
    expect(cellDisplayText(new Date('2026-07-30T14:05:00Z'))).toBe(
      '30/07/2026 14:05',
    );
    expect(cellDisplayText({ richText: [{ text: 'A' }] })).toBe('A');
    expect(cellDisplayText(null)).toBe('');
  });
});
