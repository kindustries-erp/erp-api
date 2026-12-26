import type { CreateAssetMovementDto } from '../dto/asset-movement.dto';
import { assetRow, fakeManager } from '../testing/fake-manager';
import { AssetMovementService } from './asset-movement.service';

jest.mock('@/common/numbering/document-numbering', () => ({
  nextDocumentNo: jest.fn().mockResolvedValue('PHIEU-001'),
}));
jest.mock('@/v2/core/platform/branches', () => ({
  assertBranchExists: jest.fn(),
}));

const setup = (
  rows: Parameters<typeof fakeManager>[0],
  sql: Parameters<typeof fakeManager>[1] = [],
  journalStatus: string | null = 'PENDING',
) => {
  const db = fakeManager(rows, sql);
  const service = new AssetMovementService(
    db.dataSource,
    { liveStatus: jest.fn().mockResolvedValue(journalStatus) } as never,
    { publish: jest.fn() } as never,
  );
  return { ...db, service };
};
const transfer = (over = {}) =>
  ({
    movementType: 'TRANSFER',
    movementDate: '2027-01-10',
    toBranchId: 'dt',
    holderName: 'Bình',
    reason: ' Chuyển xưởng ',
    ...over,
  }) as CreateAssetMovementDto;
const movement = (over = {}) => ({
  id: 'm1',
  assetId: 'a1',
  branchId: 'pq',
  toBranchId: 'dt',
  movementNo: 'PHIEU-001',
  movementDate: '2027-01-10',
  status: 'POSTED',
  before: { branchId: 'pq', holderName: 'An' },
  ...over,
});
const COUNTS = 'AS newer';

describe('AssetMovementService', () => {
  beforeAll(() =>
    jest.useFakeTimers({
      now: new Date('2027-01-20T03:00:00Z'),
      doNotFake: ['nextTick', 'setImmediate'],
    }),
  );
  afterAll(() => jest.useRealTimers());

  it('chuyển chi nhánh: khóa cả hai, đổi thẻ và giữ giá trị cũ để hủy', async () => {
    const asset = assetRow({ holderName: 'An' });
    const t = setup({ FixedAsset: [asset] });
    await t.service.create('a1', transfer(), 'u');
    expect(asset).toMatchObject({ branchId: 'dt', holderName: 'Bình' });
    expect(t.saved[0]).toMatchObject({
      movementNo: 'PHIEU-001',
      branchId: 'pq',
      toBranchId: 'dt',
      reason: 'Chuyển xưởng',
      before: { branchId: 'pq', holderName: 'An' },
    });
    expect(
      t.queries().filter((q) => q.includes('pg_advisory_xact_lock')),
    ).toHaveLength(2);
  });

  it('chi nhánh đã chốt tháng đó thì chặn chuyển, vẫn cho đổi người giữ', async () => {
    const closed: [string, unknown[]][] = [
      ['max(period)', [{ period: '2027-01-01' }]],
    ];
    const t = setup({ FixedAsset: [assetRow()] }, closed);
    await expect(t.service.create('a1', transfer(), 'u')).rejects.toThrow(
      'đã chốt khấu hao tháng 01/2027',
    );
    await expect(
      t.service.create('a1', transfer({ toBranchId: 'pq' }), 'u'),
    ).resolves.toEqual({ id: 'new-id' });
  });

  it('ngày phiếu trước phiếu gần nhất thì báo ngày sớm nhất', async () => {
    const t = setup({ FixedAsset: [assetRow()] }, [
      ['greatest', [{ day: '2027-01-15' }]],
    ]);
    await expect(t.service.create('a1', transfer(), 'u')).rejects.toThrow(
      '15/01/2027',
    );
    expect(t.saved).toHaveLength(0);
  });

  it('hủy phiếu trả thẻ về như cũ', async () => {
    const asset = assetRow({ branchId: 'dt', holderName: 'Bình' });
    const row = movement();
    const t = setup({ FixedAsset: [asset], FixedAssetMovement: [row] }, [
      [COUNTS, [{ newer: 0, charged: 0 }]],
    ]);
    await t.service.cancel('m1', ' Nhầm ', 'u');
    expect(asset).toMatchObject({ branchId: 'pq', holderName: 'An' });
    expect(row).toMatchObject({ status: 'CANCELLED', cancelReason: 'Nhầm' });
    await expect(t.service.cancel('m1', 'x', 'u')).rejects.toThrow('đã hủy');
  });

  it.each([
    ['phiếu mới nhất', { newer: 1, charged: 0 }, 'PENDING'],
    ['bỏ chốt trước', { newer: 0, charged: 1 }, 'PENDING'],
    ['đã duyệt', { newer: 0, charged: 0 }, 'POSTED'],
  ])('không hủy được khi: %s', async (message, counts, status) => {
    const t = setup(
      { FixedAsset: [assetRow()], FixedAssetMovement: [movement()] },
      [[COUNTS, [counts]]],
      status,
    );
    await expect(t.service.cancel('m1', 'x', 'u')).rejects.toThrow(message);
    expect(t.saved).toHaveLength(0);
  });
});
