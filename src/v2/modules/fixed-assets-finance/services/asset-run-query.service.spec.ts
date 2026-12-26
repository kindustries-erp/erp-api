import { AssetRunQueryService } from './asset-run-query.service';
import { assetRow, fakeManager } from '../testing/fake-manager';

const BRANCHES = [
  { id: 'pq', name: 'Phổ Quang' },
  { id: 'dt', name: 'Đào Trí' },
];
const posted = {
  assetId: 'a1',
  assetCode: 'TSCD-1',
  name: 'Máy nén',
  assetClass: 'FIXED_ASSET',
  branchId: 'pq',
  invoiceFlag: 1,
  originalCost: 1_200_000,
  amount: 70_000,
  accumulatedAfter: 70_000,
  splits: [{ branchId: 'dt', expenseAccountId: 'tk', amount: 70_000 }],
};
const run = {
  id: 'r1',
  branchId: 'pq',
  period: '2027-01-01',
  isDeleted: false,
  postedAt: new Date('2027-01-31T03:00:00Z'),
};

const preview = (
  rows: Parameters<typeof fakeManager>[0],
  lines: unknown[] = [],
  month = '2027-01',
  branchId?: string,
) =>
  new AssetRunQueryService(
    fakeManager(rows, [
      ['FROM branches_management', BRANCHES],
      ["status = 'DRAFT'", [{ id: 'pq', count: 2 }]],
      ['fixed_asset_run_lines_finance', lines],
    ]).dataSource,
  ).preview(month, branchId);

describe('AssetRunQueryService', () => {
  it('chưa chốt: tính trực tiếp, chi nhánh không có tài sản là EMPTY', async () => {
    const res = await preview({ FixedAsset: [assetRow()] });
    expect(res.totalAmount).toBe(100_000);
    expect(res.branches).toEqual([
      expect.objectContaining({
        branchId: 'pq',
        state: 'READY',
        runId: null,
        totalAmount: 100_000,
        assetCount: 1,
        draftCount: 2,
      }),
      expect.objectContaining({
        branchId: 'dt',
        state: 'EMPTY',
        draftCount: 0,
      }),
    ]);
    expect(res.lines[0].remainingAfter).toBe(1_100_000);
  });

  it('đã chốt: đọc số đã ghi, không tính lại từ thẻ', async () => {
    const res = await preview(
      { FixedAsset: [assetRow()], FixedAssetRun: [run] },
      [posted],
    );
    expect(res.branches[0]).toMatchObject({
      state: 'POSTED',
      runId: 'r1',
      totalAmount: 70_000,
    });
    expect(res.lines).toHaveLength(1);
    expect(res.lines[0].splits[0].branchName).toBe('Đào Trí');
  });

  it('còn tháng trước chưa chốt thì BLOCKED', async () => {
    const res = await preview({ FixedAsset: [assetRow()] }, [], '2027-02');
    expect(res.branches[0].state).toBe('BLOCKED');
    expect(res.branches[0].blockedBy.length).toBeGreaterThan(0);
  });

  it('chọn chi nhánh thì chỉ trả chi nhánh đó', async () => {
    const res = await preview(
      { FixedAsset: [assetRow()] },
      [],
      '2027-01',
      'dt',
    );
    expect(res.branches.map((b) => b.branchId)).toEqual(['dt']);
    expect(res.lines).toHaveLength(0);
  });
});
