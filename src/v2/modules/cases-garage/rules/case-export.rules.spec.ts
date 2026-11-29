import { CaseOrigin } from '../entities/case-garage.enums';
import { lineCost, splitCost, splitRevenue } from './case-export.rules';

const entry = (TaiKhoanNoCode: string, ChiPhi: number) => ({
  TaiKhoanNoCode,
  ChiPhi,
});
const journal = [
  entry('1541', 600),
  entry('1542', 200),
  entry('1543', 50),
  entry('642', 30),
  entry('521', 100),
];
const sum = (o: object) =>
  Object.values(o).reduce((s: number, v) => s + (v as number), 0);

describe('splitCost', () => {
  it('tách theo bút toán, bỏ chiết khấu, các phần cộng lại bằng chi phí', () => {
    const out = splitCost(900, journal);
    expect(out).toEqual({
      parts: 600,
      outsource: 200,
      commission: 50,
      other: 30,
      unreconciled: 20,
    });
    expect(sum(out)).toBe(900);
  });

  it('có chi phí nhưng không có bút toán thì nằm ở chênh lệch sổ', () => {
    const out = splitCost(500, null);
    expect(out.unreconciled).toBe(500);
    expect(sum(out)).toBe(500);
  });

  it('chưa ghi nhận chi phí thì trống', () => {
    expect(Object.values(splitCost(null, journal))).toEqual(
      Array(5).fill(null),
    );
  });
});

describe('splitRevenue', () => {
  const lines = [
    { productTypeCode: 'DV', amountBeforeTax: 700 },
    { productTypeCode: 'PT', amountBeforeTax: 400 },
    { productTypeCode: null, amountBeforeTax: 100 },
  ];

  it('dịch vụ + phụ tùng − chiết khấu = doanh thu thì chênh lệch 0', () => {
    expect(splitRevenue(1100, lines, journal)).toEqual({
      service: 800,
      parts: 400,
      discount: 100,
      difference: 0,
    });
  });

  it('phần thiếu không dồn vào dịch vụ', () => {
    expect(splitRevenue(1000, [], null)).toEqual({
      service: 0,
      parts: 0,
      discount: 0,
      difference: 1000,
    });
  });

  it('chưa ghi nhận doanh thu thì trống', () => {
    expect(splitRevenue(null, lines, journal).service).toBeNull();
  });
});

describe('lineCost', () => {
  it('phiếu đồng bộ lấy tổng vốn đang lưu, thiếu thì đơn giá × số lượng', () => {
    const line = { partsCost: 100, totalCost: 250, quantity: 2 };
    expect(lineCost(line, CaseOrigin.KGARA_SYNC)).toEqual({
      unit: 100,
      total: 250,
    });
    expect(
      lineCost({ ...line, totalCost: null }, CaseOrigin.KGARA_SYNC),
    ).toEqual({ unit: 100, total: 200 });
  });

  it('phiếu nhập tay: partsCost là tổng vốn như cách tính chi phí phiếu', () => {
    expect(
      lineCost(
        { partsCost: 300, totalCost: null, quantity: 3 },
        CaseOrigin.NATIVE,
      ),
    ).toEqual({ unit: 100, total: 300 });
  });
});
