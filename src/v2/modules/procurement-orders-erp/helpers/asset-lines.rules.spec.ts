import {
  assertInvoiceStatusFits,
  assetLineCosts,
  normalizeAssetLines,
  receivedAssetAmount,
} from './asset-lines.rules';

const asset = (over = {}) => ({
  lineType: 'ASSET',
  qtyOrdered: 1,
  assetClass: 'FIXED_ASSET' as const,
  ...over,
});

describe('normalizeAssetLines', () => {
  it('bắt buộc loại tài sản và số lượng nguyên', () => {
    expect(() => normalizeAssetLines([asset({ assetClass: null })])).toThrow(
      'chọn tài sản cố định hoặc công cụ dụng cụ',
    );
    expect(() => normalizeAssetLines([asset({ qtyOrdered: 1.5 })])).toThrow(
      'số nguyên',
    );
  });

  it('chi phí kèm theo không đứng một mình, dòng khác bị bỏ trường tài sản', () => {
    const cost = { lineType: 'ASSET_COST', qtyOrdered: 1 };
    expect(() => normalizeAssetLines([cost])).toThrow('ít nhất một dòng');
    const [, line] = normalizeAssetLines([
      asset(),
      { ...cost, assetClass: 'TOOL' as const },
    ]);
    expect(line).toMatchObject({ assetClass: null, assetCategoryId: null });
  });
});

describe('assetLineCosts', () => {
  it('máy nén khí 46tr cộng lắp đặt 2tr thành 48tr', () => {
    const costs = assetLineCosts([
      { id: 'a', lineType: 'ASSET', amount: '46000000' },
      { id: 'c', lineType: 'ASSET_COST', amount: '2000000' },
    ]);
    expect(costs.get('a')).toBe(48_000_000);
  });

  it('chia theo tỷ trọng, không mất đồng nào', () => {
    const costs = assetLineCosts([
      { id: 'a', lineType: 'ASSET', amount: 100 },
      { id: 'b', lineType: 'ASSET', amount: 100 },
      { id: 'c', lineType: 'ASSET', amount: 100 },
      { id: 'x', lineType: 'ASSET_COST', amount: 100 },
      { id: 's', lineType: 'SERVICE', amount: 999 },
    ]);
    const sum = [...costs.values()].reduce((s, v) => s + v, 0);
    expect(costs.size).toBe(3);
    expect(sum).toBeCloseTo(400, 2);
  });
});

describe('receivedAssetAmount', () => {
  it('ba lần nhận 1 cái của dòng 100đ cộng lại đúng 100đ', () => {
    let before = 0;
    for (const qtyBefore of [0, 1, 2]) {
      before += receivedAssetAmount({
        lineCost: 100,
        qtyOrdered: 3,
        qtyBefore,
        qty: 1,
        amountBefore: before,
      });
    }
    expect(before).toBe(100);
  });
});

it('không cho vừa gắn hóa đơn vừa chốt không có hóa đơn', () => {
  expect(() => assertInvoiceStatusFits('NONE', 'inv')).toThrow(
    'đã gắn hóa đơn',
  );
  expect(() => assertInvoiceStatusFits('PENDING', 'inv')).not.toThrow();
});
