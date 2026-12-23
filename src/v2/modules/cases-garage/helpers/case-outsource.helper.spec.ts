import type { CaseServiceResponse } from '../dto/case-response.types';
import { CaseOrigin } from '../entities/case-garage.enums';
import {
  applyLineOutsource,
  matchLedgerOutsource,
} from './case-outsource.helper';

const line = (
  id: string,
  description: string | null,
  extra: Partial<CaseServiceResponse> = {},
) =>
  ({
    id,
    description,
    productName: 'Công tháo lắp',
    productTypeCode: 'DV',
    quantity: 1,
    partsCost: null,
    totalCost: null,
    isOutsourced: false,
    outsourceCost: null,
    sourceValues: {},
    ...extra,
  }) as CaseServiceResponse;

const entry = (NoiDung: string, ChiPhi: number, TaiKhoanNoCode = '1542') => ({
  NoiDung,
  ChiPhi,
  TaiKhoanNoCode,
});

describe('case outsource helper', () => {
  // Bút toán thật của GR-PDV2607-0065.
  const LOA =
    'Thuê gia công gia công ngoài & làm hãng [51P86279] Thay loa trần & lắp đặt';

  it('nối bút toán 1542 vào đúng dòng theo nội dung, bỏ qua tài khoản khác', () => {
    const { byLine, unallocated } = matchLedgerOutsource(
      [line('a', 'Công bảo dưỡng'), line('b', ' Thay loa trần  & lắp đặt ')],
      [
        entry(LOA, 2_200_000),
        entry('Xuất kho [51P86279] Công bảo dưỡng', 9, '1541'),
      ],
    );
    expect([...byLine]).toEqual([['b', 2_200_000]]);
    expect(unallocated).toBe(0);
  });

  it('hai dòng trùng nội dung: bút toán sau vào dòng chưa có tiền, hết dòng thì cộng dồn', () => {
    const { byLine } = matchLedgerOutsource(
      [line('a', 'Sơn cửa'), line('b', 'Sơn cửa')],
      [
        entry('x [1] Sơn cửa', 1),
        entry('x [1] Sơn cửa', 2),
        entry('x [1] Sơn cửa', 4),
      ],
    );
    expect([...byLine]).toEqual([
      ['a', 5],
      ['b', 2],
    ]);
  });

  it('dòng đã đổi nội dung ở ERP vẫn khớp theo bản KGara; không khớp thì vào phần chưa gắn', () => {
    const lines = [
      line('a', 'Tên mới', { sourceValues: { description: 'Phay mâm' } }),
    ];
    expect(
      matchLedgerOutsource(lines, [
        entry('x [1] Phay mâm', 3),
        entry('x [1] Khác', 7),
      ]),
    ).toEqual({ byLine: new Map([['a', 3]]), unallocated: 7 });
    expect(matchLedgerOutsource(lines, null)).toEqual({
      byLine: new Map(),
      unallocated: 0,
    });
  });

  it('phiếu nhập tay: tiền GCN là giá vốn dòng đã đánh dấu; chưa có giá vốn thì null', () => {
    const { services, unallocatedOutsourceCost } = applyLineOutsource(
      [
        line('a', 'Gia công mâm', {
          isOutsourced: true,
          partsCost: 500_000,
          quantity: 2,
        }),
        line('b', 'Wrap', { isOutsourced: true }),
        line('c', 'Công thợ', { partsCost: 100_000 }),
      ],
      CaseOrigin.NATIVE,
      null,
    );
    expect(services.map((s) => [s.isOutsourced, s.outsourceCost])).toEqual([
      [true, 500_000],
      [true, null],
      [false, null],
    ]);
    expect(unallocatedOutsourceCost).toBe(0);
  });

  it('phiếu KGara: dòng có bút toán tự thành GCN', () => {
    const { services } = applyLineOutsource(
      [line('b', 'Thay loa trần & lắp đặt', { partsCost: 0 })],
      CaseOrigin.KGARA_SYNC,
      [entry(LOA, 2_200_000)],
    );
    expect(services[0]).toMatchObject({
      isOutsourced: true,
      outsourceCost: 2_200_000,
    });
  });
});
