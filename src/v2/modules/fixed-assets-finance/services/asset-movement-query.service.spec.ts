import { AssetMovementQueryService } from './asset-movement-query.service';
import { assetRow } from '../testing/fake-manager';
import { fakeListSource } from '../testing/fake-query-builder';

const movement = {
  id: 'v1',
  movementNo: 'DCTS-1',
  movementType: 'TRANSFER',
  assetId: 'a1',
  branchId: 'pq',
  toBranchId: 'dt',
  status: 'POSTED',
};
const setup = (rows: unknown[]) => {
  const t = fakeListSource(rows, { FixedAsset: [assetRow()] }, [
    [
      'FROM branches_management',
      [
        { id: 'pq', name: 'Phổ Quang' },
        { id: 'dt', name: 'Đào Trí' },
      ],
    ],
  ]);
  return { ...t, service: new AssetMovementQueryService(t.dataSource) };
};

describe('AssetMovementQueryService', () => {
  it('trả kèm mã tài sản và tên hai chi nhánh', async () => {
    const res = await setup([movement]).service.list({} as never);
    expect(res.items[0]).toMatchObject({
      assetCode: 'TSCD-1',
      branchName: 'Phổ Quang',
      toBranchName: 'Đào Trí',
    });
    expect(res.pagination).toMatchObject({ total: 41 });
  });

  it('khóa chi nhánh: thấy cả phiếu gửi đi và nhận về', async () => {
    const t = setup([]);
    await t.service.list({ movementType: 'TRANSFER' } as never, 'dt');
    expect(t.wheres).toContainEqual([
      '(v.branchId = :branchId OR v.toBranchId = :branchId)',
      { branchId: 'dt' },
    ]);
    expect(t.wheres).toContainEqual([
      'v.movementType = :type',
      { type: 'TRANSFER' },
    ]);
  });

  it('cỡ trang tối đa 200', async () => {
    const t = setup([]);
    await t.service.list({ page: 2, pageSize: 999 } as never);
    expect(t.qb.take).toHaveBeenCalledWith(200);
    expect(t.qb.skip).toHaveBeenCalledWith(200);
  });
});
