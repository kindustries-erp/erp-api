import {
  type AdjustableLine,
  buildAdjustedLines,
  type LinkedAdjustment,
  quantityChange,
  splitAdjustmentText,
} from './invoice-adjusted-lines.helper';

const PRICE = 'Điều chỉnh giảm đơn giá của hàng hóa dịch vụ: ';
const QUANTITY =
  'Điều chỉnh giảm số lượng, giảm thành tiền, giảm tiền thuế của hàng hóa dịch vụ:';

const line = (over: Partial<AdjustableLine> = {}): AdjustableLine => ({
  id: 'l1',
  description: 'Công tháo lắp',
  unit: 'CÔNG',
  quantity: 2,
  unitPrice: 500,
  preVatAmount: 1000,
  totalAmount: 1080,
  ...over,
});
const adjustment = (
  lines: AdjustableLine[],
  over: Partial<LinkedAdjustment> = {},
): LinkedAdjustment => ({
  invoiceId: 'a1',
  invoiceNo: '2146',
  invoiceDate: '2026-10-01',
  totalAmount: lines.reduce((sum, l) => sum + l.totalAmount, 0),
  lines,
  ...over,
});

describe('splitAdjustmentText', () => {
  it('bỏ câu điều chỉnh đứng đầu, giữ nguyên tên hàng có dấu hai chấm', () => {
    expect(splitAdjustmentText(`${PRICE}Công tháo lắp`).item).toBe(
      'Công tháo lắp',
    );
    expect(splitAdjustmentText(`${QUANTITY}Lọc: dầu`).item).toBe('Lọc: dầu');
    expect(splitAdjustmentText('Công kiểm tra Vin: RLNV')).toEqual({
      action: '',
      item: 'Công kiểm tra Vin: RLNV',
    });
  });
});

describe('quantityChange', () => {
  it.each([
    ['giảm đơn giá ghi số lượng dương', `${PRICE}X`, 1, -300, -300, 0],
    ['giảm số lượng ghi số âm', `${QUANTITY}X`, -1, 500, -500, -1],
    ['giảm số lượng ghi số dương', `${QUANTITY}X`, 1, -500, -500, -1],
    ['không nêu loại, số âm', 'X', -1, 500, -500, -1],
    ['không nêu loại, giảm tiền', 'X', 1, -300, -300, 0],
    ['tăng cùng đơn giá là thêm số lượng', 'X', 1, 500, 500, 1],
    ['tăng khác đơn giá là tăng giá', 'X', 2, 50, 100, 0],
  ])('%s', (_name, description, quantity, unitPrice, preVatAmount, expected) =>
    expect(
      quantityChange(
        line({ description, quantity, unitPrice, preVatAmount }),
        line(),
      ),
    ).toBe(expected),
  );
});

describe('buildAdjustedLines', () => {
  it('giảm đơn giá chỉ đổi tiền; giảm số lượng đổi cả hai', () => {
    const originals = [
      line(),
      line({ id: 'l2', description: 'TIRE 205 55R17 95V', unit: 'CHIẾC' }),
    ];
    const out = buildAdjustedLines(originals, [
      adjustment([
        line({
          id: 'x1',
          description: `${PRICE}Công  tháo lắp`,
          unitPrice: -100,
          preVatAmount: -200,
          totalAmount: -216,
        }),
        line({
          id: 'x2',
          description: `${QUANTITY}TIRE 205 55R17 95V`,
          unit: 'CHIẾC',
          quantity: -1,
          preVatAmount: -500,
          totalAmount: -540,
        }),
      ]),
    ]);
    expect(out.lines[0]).toEqual({
      lineId: 'l1',
      adjustment: { quantity: 0, preVatAmount: -200, totalAmount: -216 },
      effective: { quantity: 2, preVatAmount: 800, totalAmount: 864 },
    });
    expect(out.lines[1].effective).toEqual({
      quantity: 1,
      preVatAmount: 500,
      totalAmount: 540,
    });
    expect(out.unmatched).toEqual([]);
    expect(out.adjustments[0].unspecifiedAmount).toBe(0);
  });

  it('cộng dồn nhiều hóa đơn điều chỉnh vào cùng một dòng', () => {
    const cut = (id: string) =>
      adjustment(
        [
          line({
            id,
            description: `${PRICE}Công tháo lắp`,
            preVatAmount: -100,
            totalAmount: -108,
          }),
        ],
        { invoiceId: id },
      );
    const out = buildAdjustedLines([line()], [cut('a1'), cut('a2')]);
    expect(out.lines[0].effective.totalAmount).toBe(864);
    expect(out.adjustments).toHaveLength(2);
  });

  it('hai dòng gốc cùng tên: mỗi dòng điều chỉnh vào một dòng', () => {
    const cut = (id: string) =>
      line({ id, preVatAmount: -100, totalAmount: -108, quantity: 0 });
    const out = buildAdjustedLines(
      [line(), line({ id: 'l2' })],
      [adjustment([cut('x1'), cut('x2')])],
    );
    expect(out.lines.map((l) => l.adjustment.totalAmount)).toEqual([
      -108, -108,
    ]);
  });

  it('không tìm thấy dòng gốc thì liệt kê riêng, không cộng vào dòng nào', () => {
    const out = buildAdjustedLines(
      [line()],
      [
        adjustment([
          line({
            id: 'x1',
            description: `${PRICE}Sơn cản trước`,
            preVatAmount: -100,
            totalAmount: -108,
          }),
        ]),
      ],
    );
    expect(out.lines[0].adjustment.totalAmount).toBe(0);
    expect(out.unmatched).toEqual([
      {
        id: 'x1',
        invoiceId: 'a1',
        invoiceNo: '2146',
        description: 'Sơn cản trước',
        unit: 'CÔNG',
        quantity: 0,
        preVatAmount: -100,
        totalAmount: -108,
      },
    ]);
  });

  it('hóa đơn chỉ ghi nội dung: cả số tiền là phần không rõ dòng hàng', () => {
    const note = line({
      id: 'x1',
      description: 'Hóa đơn điều chỉnh giảm 527.214 cho hóa đơn điện tử',
      quantity: 0,
      unitPrice: 0,
      preVatAmount: 0,
      totalAmount: 0,
    });
    const out = buildAdjustedLines(
      [line()],
      [adjustment([note], { totalAmount: -527214 })],
    );
    expect(out.unmatched).toEqual([]);
    expect(out.adjustments[0].unspecifiedAmount).toBe(-527214);
  });

  it('dòng chiết khấu của hóa đơn gốc giữ dấu âm', () => {
    const out = buildAdjustedLines([line({ lineKind: 'DISCOUNT' })], []);
    expect(out.lines[0].effective.totalAmount).toBe(-1080);
  });
});
