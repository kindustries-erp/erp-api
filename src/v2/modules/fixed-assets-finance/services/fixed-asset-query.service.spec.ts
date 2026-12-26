import { FixedAssetQueryService } from './fixed-asset-query.service';
import { assetRow } from '../testing/fake-manager';
import { fakeListSource } from '../testing/fake-query-builder';

const LABEL = {
  id: 'a1',
  categoryName: 'Máy móc',
  branchName: 'Phổ Quang',
  orderNo: 'DMH-1',
};
const setup = (
  rows: unknown[] = [assetRow()],
  related: Parameters<typeof fakeListSource>[1] = {},
) => {
  const t = fakeListSource(rows, related, [
    ['AS "categoryName"', [LABEL]],
    ['FROM branches_management WHERE id', [{ id: 'dt', name: 'Đào Trí' }]],
    [
      'CROSS JOIN LATERAL',
      [
        { key: 'ALL', count: 3 },
        { key: 'DRAFT', count: 1 },
      ],
    ],
    ['fixed_asset_run_lines_finance', [{ period: '2027-01-01', amount: 1 }]],
  ]);
  return { ...t, service: new FixedAssetQueryService(t.dataSource) };
};

describe('FixedAssetQueryService', () => {
  it('danh sách kèm nhãn nhóm, chi nhánh và lọc đúng điều kiện', async () => {
    const t = setup();
    const res = await t.service.list({ status: 'IN_USE' } as never, 'pq');
    expect(res.items[0]).toMatchObject({
      assetCode: 'TSCD-1',
      categoryName: 'Máy móc',
      branchName: 'Phổ Quang',
    });
    expect(t.wheres).toEqual(
      expect.arrayContaining([
        ['a.isDeleted = false', undefined],
        ['a.branchId = :branchId', { branchId: 'pq' }],
        ['a.status = :status', { status: 'IN_USE' }],
      ]),
    );
  });

  it('xem tổng thì không thêm điều kiện chi nhánh; xuất Excel có giới hạn', async () => {
    const t = setup();
    await expect(t.service.listAll({} as never)).resolves.toHaveLength(1);
    expect(t.wheres).toHaveLength(1);
    expect(t.qb.take).toHaveBeenCalledWith(20_000);
  });

  it('cột lạ thì trả trang lựa chọn rỗng', async () => {
    const t = setup();
    const res = await t.service.columnOptions(
      'la',
      undefined,
      1,
      20,
      undefined,
    );
    expect(res.items).toEqual([]);
    expect(t.wheres).toHaveLength(0);
  });

  it('đếm theo trạng thái', async () => {
    await expect(setup().service.stats('pq')).resolves.toEqual({
      ALL: 3,
      DRAFT: 1,
    });
  });

  it('chi tiết có nơi chịu chi phí và các tháng đã trích', async () => {
    const t = setup([], {
      FixedAsset: [assetRow()],
      FixedAssetAllocation: [
        { assetId: 'a1', branchId: 'dt', expenseAccountId: 'tk', percent: 30 },
      ],
    });
    const res = await t.service.findOne('a1');
    expect(res.allocations).toEqual([
      {
        branchId: 'dt',
        branchName: 'Đào Trí',
        expenseAccountId: 'tk',
        percent: 30,
      },
    ]);
    expect(res.charges).toHaveLength(1);
  });

  it('thẻ không có hoặc đã xóa thì báo không tìm thấy', async () => {
    const t = setup([], { FixedAsset: [assetRow({ isDeleted: true })] });
    await expect(t.service.findOne('a1')).rejects.toThrow(
      'Không tìm thấy tài sản',
    );
  });
});
