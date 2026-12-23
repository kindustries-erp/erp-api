import { B02_CATALOG } from '../constants/b02.catalog';
import type { AccountMonthRow } from '../constants/financial-statement.types';
import { buildB02Rows } from './b02-report.helper';

const r = (
  code: string,
  month: number,
  debit: number,
  credit: number,
): AccountMonthRow => ({
  code,
  month,
  debit,
  credit,
});

/** Tháng 12: bán 100, giảm trừ 5, giá vốn 60, phí NH 1, thu khác 3, thuế TNDN 7. */
const DEC: AccountMonthRow[] = [
  r('5111021', 12, 5, 100),
  r('632021', 12, 60, 0),
  r('6425', 12, 1, 0),
  r('711', 12, 0, 3),
  r('8211', 12, 7, 0),
  r('5111021', 0, 0, 999),
];

const byCode = (rows: ReturnType<typeof buildB02Rows>) =>
  Object.fromEntries(rows.map((x) => [x.code, x]));

describe('buildB02Rows', () => {
  it('TT200: 10 = 01 − 02, 20, 30, 50 = 30 + 40, 60 = 50 − 51 − 52; bỏ tháng 0', () => {
    const rows = byCode(buildB02Rows(B02_CATALOG.TT200.lines, DEC));
    expect(rows['01'].months[11]).toBe(100);
    expect(rows['02'].months[11]).toBe(5);
    expect(rows['10'].total).toBe(95);
    expect(rows['20'].total).toBe(35);
    expect(rows['26'].total).toBe(1);
    expect(rows['30'].total).toBe(34);
    expect(rows['40'].total).toBe(3);
    expect(rows['50'].total).toBe(37);
    expect(rows['60'].total).toBe(30);
    expect(rows['01'].months.slice(0, 11).every((v) => v === 0)).toBe(true);
  });

  it('TT133: chi phí 641 và 642 gộp vào 24; thuế 821', () => {
    const rows = byCode(
      buildB02Rows(B02_CATALOG.TT133.lines, [...DEC, r('6411', 12, 2, 0)]),
    );
    expect(rows['24'].total).toBe(3);
    expect(rows['25']).toBeUndefined();
    expect(rows['30'].total).toBe(32);
    expect(rows['60'].total).toBe(28);
  });
});
