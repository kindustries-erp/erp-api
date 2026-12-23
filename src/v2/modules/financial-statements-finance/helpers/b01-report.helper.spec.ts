import { B01_CATALOG } from '../constants/b01.catalog';
import type { AccountMonthRow } from '../constants/financial-statement.types';
import { buildB01Rows } from './b01-report.helper';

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

/**
 * Đầu năm: vốn góp 500 bằng tiền. Tháng 12: bán chịu 100 (131/511), giá vốn 60 từ kho mua chịu
 * (156/331 rồi 632/156), khách trả trước 20 vào quỹ (111/131 vượt).
 */
const DATA: AccountMonthRow[] = [
  r('1111021', 0, 500, 0),
  r('4111', 0, 0, 500),
  r('131021', 12, 100, 120),
  r('5111021', 12, 0, 100),
  r('1561021', 12, 60, 60),
  r('331021', 12, 0, 60),
  r('632021', 12, 60, 0),
  r('1111021', 12, 120, 0),
];

describe('buildB01Rows', () => {
  it.each(['TT200', 'TT133'] as const)(
    '%s: Tài sản = Nguồn vốn, 421 cộng lợi nhuận kỳ',
    (regime) => {
      const catalog = B01_CATALOG[regime];
      const rows = Object.fromEntries(
        buildB01Rows(catalog, DATA).map((x) => [x.code, x]),
      );
      const [asset, source] = catalog.check;
      expect(rows[asset].opening).toBe(500);
      expect(rows[asset].total).toBe(620);
      expect(rows[source].total).toBe(620);
      expect(rows.DIFF.total).toBe(0);
      expect(rows.UNMAPPED.total).toBe(0);
      const profit = regime === 'TT200' ? '421' : '417';
      expect(rows[profit].total).toBe(40);
      // Khách trả vượt 20: dư Có 131 sang "Người mua trả tiền trước".
      expect(rows['312'].total).toBe(20);
      expect(rows['311'].total).toBe(60);
      expect(rows[asset].months[10]).toBe(500);
    },
  );

  it('TK chưa ánh xạ hiện ở UNMAPPED và làm lệch DIFF', () => {
    const rows = Object.fromEntries(
      buildB01Rows(B01_CATALOG.TT200, [
        r('0099', 3, 10, 0),
        r('4111', 3, 0, 10),
      ]).map((x) => [x.code, x]),
    );
    expect(rows.UNMAPPED.total).toBe(10);
    expect(rows.DIFF.total).toBe(-10);
  });
});
