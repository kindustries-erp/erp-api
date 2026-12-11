import {
  coerceCell,
  normalizeCellValue,
  parseImportBoolean,
  parseImportDate,
  parseImportNumber,
} from './cell-value.helper';
import { ImportErrorCode } from './xlsx-import.constants';
import { ImportColumnDef } from './xlsx-import.types';

type Row = {
  code: string;
  qty: number;
  day: Date;
  active: boolean;
  kind: string;
};

const col = (over: Partial<ImportColumnDef<Row>>): ImportColumnDef<Row> => ({
  key: 'code',
  header: 'Mã',
  type: 'string',
  ...over,
});

describe('cell-value.helper', () => {
  describe('normalizeCellValue', () => {
    it('rút richText, formula, hyperlink và bỏ ô lỗi', () => {
      expect(
        normalizeCellValue({ richText: [{ text: ' AB' }, { text: 'C ' }] }),
      ).toBe('ABC');
      expect(normalizeCellValue({ formula: 'A1*2', result: 10 })).toBe(10);
      expect(normalizeCellValue({ sharedFormula: 'A1', result: 'x' })).toBe(
        'x',
      );
      expect(normalizeCellValue({ text: 'link', hyperlink: 'http://a' })).toBe(
        'link',
      );
      expect(normalizeCellValue({ error: '#N/A' })).toBeNull();
      expect(normalizeCellValue('   ')).toBeNull();
      expect(normalizeCellValue(undefined)).toBeNull();
    });
  });

  describe('parseImportNumber', () => {
    it.each([
      ['1.234.567', 1234567],
      ['1,234,567', 1234567],
      ['1.234,5', 1234.5],
      ['1,234.5', 1234.5],
      ['1.234', 1234],
      ['1,5', 1.5],
      ['0.125', 0.125],
      ['(1.000)', -1000],
      ['-2,5', -2.5],
      ['1.000 đ', 1000],
      [42, 42],
    ])('%p → %p', (input, expected) => {
      expect(parseImportNumber(input as string)).toBe(expected);
    });

    it.each(['abc', '1,23,4', '', '1.2.3a'])('%p → null', (input) => {
      expect(parseImportNumber(input)).toBeNull();
    });
  });

  describe('parseImportDate (giờ VN +07:00)', () => {
    it('đọc dd/MM/yyyy và yyyy-MM-dd', () => {
      expect(parseImportDate('30/07/2026')?.toISOString()).toBe(
        '2026-07-29T17:00:00.000Z',
      );
      expect(parseImportDate('2026-07-30')?.toISOString()).toBe(
        '2026-07-29T17:00:00.000Z',
      );
      expect(parseImportDate('30-07-2026 14:59:13')?.toISOString()).toBe(
        '2026-07-30T07:59:13.000Z',
      );
    });

    it('đọc Date của exceljs và serial Excel', () => {
      expect(
        parseImportDate(new Date('2026-07-30T00:00:00Z'))?.toISOString(),
      ).toBe('2026-07-29T17:00:00.000Z');
      expect(parseImportDate(46233)?.toISOString()).toBe(
        '2026-07-29T17:00:00.000Z',
      );
    });

    it('từ chối ngày không tồn tại hoặc sai định dạng', () => {
      expect(parseImportDate('31/02/2026')).toBeNull();
      expect(parseImportDate('13/13/2026')).toBeNull();
      expect(parseImportDate('hôm qua')).toBeNull();
      expect(parseImportDate('1/2/3')).toBeNull();
    });

    it('năm 2 chữ số theo pivot 30, serial dạng chuỗi, dấu phân cách lặp', () => {
      expect(parseImportDate('30/06/26')?.toISOString()).toBe(
        '2026-06-29T17:00:00.000Z',
      );
      expect(parseImportDate('01/06/93')?.toISOString()).toBe(
        '1993-05-31T17:00:00.000Z',
      );
      expect(parseImportDate('46233')?.toISOString()).toBe(
        '2026-07-29T17:00:00.000Z',
      );
      expect(parseImportDate('26//11/2025')?.toISOString()).toBe(
        '2025-11-25T17:00:00.000Z',
      );
      expect(parseImportDate('123456')).toBeNull();
    });
  });

  it('parseImportBoolean', () => {
    expect(parseImportBoolean('Có')).toBe(true);
    expect(parseImportBoolean('x')).toBe(true);
    expect(parseImportBoolean('Không')).toBe(false);
    expect(parseImportBoolean(0)).toBe(false);
    expect(parseImportBoolean('maybe')).toBeNull();
  });

  describe('coerceCell', () => {
    it('ô trống: bắt buộc thì REQUIRED, không bắt buộc thì null', () => {
      expect(coerceCell(col({ required: true }), '')).toMatchObject({
        ok: false,
        code: ImportErrorCode.REQUIRED,
      });
      expect(coerceCell(col({}), null)).toEqual({ ok: true, value: null });
    });

    it('number kiểm min/max', () => {
      const def = col({ key: 'qty', type: 'number', min: 0, max: 100 });
      expect(coerceCell(def, '1.000')).toMatchObject({
        code: ImportErrorCode.OUT_OF_RANGE,
      });
      expect(coerceCell(def, '-1')).toMatchObject({
        code: ImportErrorCode.OUT_OF_RANGE,
      });
      expect(coerceCell(def, 'abc')).toMatchObject({
        code: ImportErrorCode.INVALID_NUMBER,
      });
      expect(coerceCell(def, '12,5')).toEqual({ ok: true, value: 12.5 });
    });

    it('enum trả giá trị chuẩn, không phân biệt hoa thường', () => {
      const def = col({ key: 'kind', type: 'enum', enumValues: ['VT', 'BTP'] });
      expect(coerceCell(def, 'btp')).toEqual({ ok: true, value: 'BTP' });
      expect(coerceCell(def, 'TP')).toMatchObject({
        code: ImportErrorCode.INVALID_ENUM,
      });
    });

    it('string kiểm maxLength rồi áp transform', () => {
      const def = col({
        maxLength: 5,
        transform: (v) => String(v).toUpperCase(),
      });
      expect(coerceCell(def, ' ab1 ')).toEqual({ ok: true, value: 'AB1' });
      expect(coerceCell(def, 'abcdef')).toMatchObject({
        code: ImportErrorCode.TOO_LONG,
      });
      expect(coerceCell(col({}), 123)).toEqual({ ok: true, value: '123' });
    });

    it('date và boolean báo lỗi đúng mã', () => {
      expect(coerceCell(col({ key: 'day', type: 'date' }), 'x')).toMatchObject({
        code: ImportErrorCode.INVALID_DATE,
      });
      expect(
        coerceCell(col({ key: 'active', type: 'boolean' }), '?'),
      ).toMatchObject({
        code: ImportErrorCode.INVALID_BOOLEAN,
      });
    });
  });
});
