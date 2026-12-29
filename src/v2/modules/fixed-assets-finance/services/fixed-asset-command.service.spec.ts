import { assetRow, fakeManager } from '../testing/fake-manager';
import { FixedAssetCommandService } from './fixed-asset-command.service';

jest.mock('@/v2/core/platform/branches', () => ({
  assertBranchIdsExist: jest.fn(),
}));

const category = (over = {}) => ({
  id: 'c1',
  assetClass: 'FIXED_ASSET',
  accumulatedAccountId: 'tk214',
  expenseAccountId: 'tk6424',
  isDeleted: false,
  isActive: true,
  ...over,
});
const setup = (
  asset = assetRow({ status: 'DRAFT', startPeriod: null, inUseDate: null }),
  sql: Parameters<typeof fakeManager>[1] = [],
  cat = category(),
) => {
  const db = fakeManager(
    { FixedAsset: [asset], FixedAssetCategory: [cat] },
    sql,
  );
  return { ...db, asset, service: new FixedAssetCommandService(db.dataSource) };
};
const use = (over = {}) =>
  ({ categoryId: 'c1', inUseDate: '2026-12-26', months: 24, ...over }) as never;

describe('FixedAssetCommandService', () => {
  it('đưa vào dùng trước 01/2027 thì tính từ 01/2027', async () => {
    const t = setup();
    await t.service.putInUse('a1', use(), 'u');
    expect(t.asset).toMatchObject({
      status: 'IN_USE',
      startPeriod: '2027-01-01',
      monthlyAmount: 50_000,
      months: 24,
    });
    expect(t.inserted).toEqual([
      expect.objectContaining({ eventType: 'IN_USE' }),
    ]);
  });

  it('chặn thẻ không còn nháp, nhóm khác loại, tháng đã chốt', async () => {
    await expect(
      setup(assetRow()).service.putInUse('a1', use(), 'u'),
    ).rejects.toThrow('thẻ nháp');
    await expect(
      setup(undefined, [], category({ assetClass: 'TOOL' })).service.putInUse(
        'a1',
        use(),
        'u',
      ),
    ).rejects.toThrow('khác loại');
    await expect(
      setup(undefined, [
        ['max(period)', [{ period: '2027-01-01' }]],
      ]).service.putInUse('a1', use(), 'u'),
    ).rejects.toThrow('đã chốt');
  });

  it('tỷ lệ chia chi phí phải đủ 100%', async () => {
    const t = setup(assetRow());
    const share = (branchId: string, percent: number) => ({
      branchId,
      percent,
    });
    await expect(
      t.service.update('a1', { allocations: [share('pq', 70)] } as never, 'u'),
    ).rejects.toThrow('100');
    await t.service.update(
      'a1',
      { allocations: [share('pq', 70), share('dt', 30)] } as never,
      'u',
    );
    expect(t.inserted.map((r) => r.percent ?? r.eventType)).toEqual([
      70,
      30,
      'ALLOCATION_CHANGED',
    ]);
  });

  it('trả về nháp khi chưa trích và chưa có phiếu', async () => {
    const t = setup(assetRow());
    await t.service.backToDraft('a1', 'u');
    expect(t.asset).toMatchObject({ status: 'DRAFT', inUseDate: null });
    await expect(
      setup(assetRow({ chargedThrough: '2027-01-01' })).service.backToDraft(
        'a1',
        'u',
      ),
    ).rejects.toThrow('đã khấu hao');
    await expect(
      setup(assetRow(), [['AS count', [{ count: 1 }]]]).service.backToDraft(
        'a1',
        'u',
      ),
    ).rejects.toThrow('biến động hoặc kiểm kê');
  });

  it('chỉ xóa được thẻ đầu kỳ', async () => {
    await expect(setup(assetRow()).service.removeOpening('a1')).rejects.toThrow(
      'hủy lần nhận',
    );
    const t = setup(assetRow({ sourceType: 'OPENING' }));
    await t.service.removeOpening('a1');
    expect(t.asset.isDeleted).toBe(true);
  });
});
