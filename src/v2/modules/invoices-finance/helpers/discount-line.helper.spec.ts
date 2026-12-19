import { inferDiscountLineIds } from './discount-line.helper';

const line = (
  id: string,
  description: string | null,
  preVatAmount: number,
  lineKind?: 'GOODS' | 'DISCOUNT',
) => ({ id, description, preVatAmount, lineKind });

const infer = (lines: ReturnType<typeof line>[], header: number) => [
  ...inferDiscountLineIds(lines, header),
];

describe('inferDiscountLineIds', () => {
  it('nhận dòng giảm trừ khi đổi dấu thì khớp đầu hóa đơn', () => {
    expect(
      infer(
        [
          line('a', 'Công sửa chữa', 3_765_000),
          line('b', 'GIẢM PHẦN KHÁCH HÀNG THANH TOÁN, KHẤU TRỪ', 1_316_250),
        ],
        2_448_750,
      ),
    ).toEqual(['b']);
  });

  it.each([
    'Chiết khấu mã A-9IMF',
    '  MỨC KHẤU TRỪ VÀ GIẢM TRỪ',
    'Khấu trừ bảo hiểm',
    'KHOẢN MIỄN THƯỜNG THEO QUY ĐỊNH',
    'Giảm giá',
  ])('nhận diễn giải "%s"', (text) => {
    expect(
      infer([line('a', 'Hàng', 100_000), line('b', text, 10_000)], 90_000),
    ).toEqual(['b']);
  });

  it('nhiều dòng giảm trừ trên một hóa đơn', () => {
    expect(
      infer(
        [
          line('a', 'Pin', 79_308_401),
          line('b', 'GIẢM PHẦN KHÁCH HÀNG THANH TOÁN', 7_272_727),
          line('c', 'Giảm trừ theo quy định', 1_297_456),
        ],
        70_738_218,
      ),
    ).toEqual(['b', 'c']);
  });

  it('không nhận khi tổng các dòng đã khớp: hóa đơn thu riêng khoản khấu trừ', () => {
    expect(
      infer([line('a', 'Mức khấu trừ bảo hiểm', 500_000)], 500_000),
    ).toEqual([]);
  });

  it('giảm xóc, giảm chấn là phụ tùng', () => {
    expect(
      infer(
        [line('a', 'Hàng', 100_000), line('b', 'GIẢM XÓC TRƯỚC', 10_000)],
        90_000,
      ),
    ).toEqual([]);
  });

  it('không nhận khi đổi dấu vẫn lệch (dòng bị lưu trùng)', () => {
    expect(
      infer(
        [line('a', 'Giảm trừ', 500_000), line('b', 'Giảm trừ', 500_000)],
        500_000,
      ),
    ).toEqual([]);
  });

  it('giữ loại dòng đã biết từ dữ liệu gốc', () => {
    const goods = line('b', 'Chiết khấu', 10_000, 'GOODS');
    expect(infer([line('a', 'Hàng', 100_000), goods], 90_000)).toEqual([]);
    const known = line('b', 'Chiết khấu', 10_000, 'DISCOUNT');
    expect(infer([line('a', 'Hàng', 100_000), known], 90_000)).toEqual([]);
  });

  it('bỏ qua dòng trống diễn giải và dòng đã âm', () => {
    expect(
      infer(
        [line('a', null, 100_000), line('b', 'Chiết khấu', -10_000)],
        90_000,
      ),
    ).toEqual([]);
  });
});
