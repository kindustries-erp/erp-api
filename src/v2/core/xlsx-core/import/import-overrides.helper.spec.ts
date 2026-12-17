import {
  IMPORT_OVERRIDE_MAX_VALUE_LENGTH,
  ImportOverridesError,
  parseImportOverrides,
} from './import-overrides.helper';
import { ImportSchema } from './xlsx-import.types';

type Row = { name: string; cccd: string | null };
const schema: ImportSchema<Row> = {
  maxRows: 3,
  columns: [
    { key: 'name', header: 'Họ và tên', type: 'string', required: true },
    { key: 'cccd', header: 'Số CCCD', type: 'string' },
  ],
};

describe('parseImportOverrides', () => {
  it('trống hoặc không gửi → undefined', () => {
    expect(parseImportOverrides(undefined, schema)).toBeUndefined();
    expect(parseImportOverrides('  ', schema)).toBeUndefined();
  });

  it('đọc cells và skipRows (bỏ trùng), giá trị null = để trống', () => {
    expect(
      parseImportOverrides(
        JSON.stringify({
          cells: { '131': { cccd: '001090000009', name: null } },
          skipRows: [5, 5, 7],
        }),
        schema,
      ),
    ).toEqual({
      cells: { 131: { cccd: '001090000009', name: null } },
      skipRows: [5, 7],
    });
  });

  it.each([
    ['{bad', 'JSON'],
    ['[]', 'object'],
    [JSON.stringify({ cells: { '0': { name: 'A' } } }), 'Số dòng'],
    [JSON.stringify({ cells: { x: { name: 'A' } } }), 'Số dòng'],
    [JSON.stringify({ cells: { '2': { email: 'a' } } }), 'không có trong mẫu'],
    [JSON.stringify({ cells: { '2': { name: 5 } } }), 'phải là chuỗi'],
    [JSON.stringify({ cells: { '2': 'A' } }), 'phải là object'],
    [JSON.stringify({ skipRows: 'all' }), 'bỏ qua'],
    [JSON.stringify({ skipRows: [1, 2, 3, 4] }), 'bỏ qua'],
    [JSON.stringify({ cells: { 1: {}, 2: {}, 3: {}, 4: {} } }), 'vượt quá 3'],
    [
      JSON.stringify({
        cells: {
          2: { name: 'x'.repeat(IMPORT_OVERRIDE_MAX_VALUE_LENGTH + 1) },
        },
      }),
      'quá dài',
    ],
  ])('từ chối %s', (json, message) => {
    expect(() => parseImportOverrides(json, schema)).toThrow(
      ImportOverridesError,
    );
    expect(() => parseImportOverrides(json, schema)).toThrow(message);
  });
});
