import { fakeManager } from '../testing/fake-manager';
import { AssetCategoryService } from './asset-category.service';

const ACCOUNTS: [string, unknown[]] = [
  'account_code = ANY',
  ['211', '214', '242', '6423', '6424'].map((code) => ({
    id: `tk${code}`,
    code,
  })),
];
const setup = (
  sql: Parameters<typeof fakeManager>[1] = [],
  rows: Parameters<typeof fakeManager>[0] = {},
) => {
  const db = fakeManager(rows, [...sql!, ACCOUNTS]);
  return { ...db, service: new AssetCategoryService(db.dataSource) };
};
const dto = (over = {}) =>
  ({
    code: ' mm ',
    name: ' Máy ',
    assetClass: 'FIXED_ASSET',
    defaultMonths: 60,
    ...over,
  }) as never;

describe('AssetCategoryService', () => {
  it('tạo nhóm: chuẩn hóa mã, lấy tài khoản mặc định theo loại', async () => {
    const t = setup();
    await t.service.create(dto(), 'u');
    expect(t.saved[0]).toMatchObject({
      code: 'MM',
      name: 'Máy',
      assetAccountId: 'tk211',
      accumulatedAccountId: 'tk214',
      expenseAccountId: 'tk6424',
      thresholdAmount: 30_000_000,
    });
    await t.service.create(dto({ assetClass: 'TOOL', defaultMonths: 12 }), 'u');
    expect(t.saved[1]).toMatchObject({ accumulatedAccountId: 'tk242' });
  });

  it('từ chối mã trùng và công cụ quá 36 tháng', async () => {
    const t = setup([['upper(code)', [{ id: 'c9' }]]]);
    await expect(t.service.create(dto(), 'u')).rejects.toThrow('MM đã có');
    await expect(
      t.service.create(dto({ assetClass: 'TOOL', defaultMonths: 37 }), 'u'),
    ).rejects.toThrow('tối đa');
  });

  it('nhóm đang dùng: không đổi loại, không xóa', async () => {
    const row = {
      id: 'c1',
      code: 'MM',
      name: 'Máy',
      assetClass: 'FIXED_ASSET',
      isDeleted: false,
    };
    const t = setup([['asset_category_id', [{ count: 3 }]]], {
      FixedAssetCategory: [row],
    });
    await expect(
      t.service.update('c1', { assetClass: 'TOOL' }),
    ).rejects.toThrow('3 tài sản');
    await expect(t.service.remove('c1')).rejects.toThrow('không xóa được');
    expect(row.isDeleted).toBe(false);
  });
});
