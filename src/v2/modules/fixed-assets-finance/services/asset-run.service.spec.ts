import { assertPostablePeriod, AssetRunService } from './asset-run.service';
import { assetRow, fakeManager } from '../testing/fake-manager';

const setup = (
  rows: Parameters<typeof fakeManager>[0],
  sql: Parameters<typeof fakeManager>[1] = [],
  journalStatus: string | null = 'PENDING',
) => {
  const db = fakeManager(rows, sql);
  const bus = { publish: jest.fn() };
  const journal = { liveStatus: jest.fn().mockResolvedValue(journalStatus) };
  const service = new AssetRunService(
    db.dataSource,
    journal as never,
    bus as never,
  );
  return { ...db, bus, service };
};

const run = () => ({
  id: 'r1',
  branchId: 'pq',
  period: '2027-01-01',
  isDeleted: false,
});
const charged = (over = {}) =>
  assetRow({
    accumulated: 100_000,
    chargedMonths: 1,
    chargedThrough: '2027-01-01',
    ...over,
  });
const line = { runId: 'r1', assetId: 'a1', amount: 100_000 };

describe('AssetRunService', () => {
  beforeAll(() =>
    jest.useFakeTimers({
      now: new Date('2027-01-20T03:00:00Z'),
      doNotFake: ['nextTick', 'setImmediate'],
    }),
  );
  afterAll(() => jest.useRealTimers());

  it('chốt: cộng số đã trích, giữ dòng chia và báo hạch toán', async () => {
    const asset = assetRow();
    const t = setup({ FixedAsset: [asset] });
    await expect(t.service.post('2027-01', 'pq', 'u')).resolves.toEqual({
      id: 'new-id',
    });
    expect(asset).toMatchObject({
      accumulated: 100_000,
      chargedMonths: 1,
      chargedThrough: '2027-01-01',
    });
    expect(t.saved[0]).toMatchObject({ totalAmount: 100_000, assetCount: 1 });
    expect(t.bus.publish).toHaveBeenCalledTimes(1);
  });

  it('tháng đã chốt thì từ chối, không ghi gì', async () => {
    const t = setup({ FixedAssetRun: [run()], FixedAsset: [assetRow()] });
    await expect(t.service.post('2027-01', 'pq', 'u')).rejects.toThrow(
      'Tháng 01/2027 đã chốt',
    );
    expect(t.saved).toHaveLength(0);
    expect(t.bus.publish).not.toHaveBeenCalled();
  });

  it('còn tháng trước chưa chốt, không có tài sản, thiếu chi nhánh', async () => {
    const t = setup({ FixedAsset: [assetRow()] });
    await expect(t.service.post('2027-02', 'pq', 'u')).rejects.toThrow(
      'TSCD-1',
    );
    await expect(setup({}).service.post('2027-01', 'pq', 'u')).rejects.toThrow(
      'không có tài sản',
    );
    await expect(t.service.post('2027-01', undefined, 'u')).rejects.toThrow(
      'chọn chi nhánh',
    );
  });

  it('bỏ chốt: trả lại số đã trích và xóa mềm kỳ', async () => {
    const asset = charged();
    const row = run();
    const t = setup({
      FixedAssetRun: [row],
      FixedAssetRunLine: [line],
      FixedAsset: [asset],
    });
    await t.service.reopen('r1', ' Sai số ', 'u');
    expect(asset).toMatchObject({
      accumulated: 0,
      chargedMonths: 0,
      chargedThrough: null,
    });
    expect(row).toMatchObject({ isDeleted: true, reopenReason: 'Sai số' });
  });

  it.each([
    ['tháng mới nhất', charged({ chargedThrough: '2027-02-01' }), [], null],
    ['phiếu biến động', charged(), [['DISTINCT', [{ code: 'TSCD-1' }]]], null],
    ['đã duyệt', charged(), [], 'POSTED'],
  ])('không bỏ chốt được khi: %s', async (message, asset, sql, status) => {
    const t = setup(
      {
        FixedAssetRun: [run()],
        FixedAssetRunLine: [line],
        FixedAsset: [asset],
      },
      sql as [string, unknown[]][],
      status,
    );
    await expect(t.service.reopen('r1', 'x', 'u')).rejects.toThrow(message);
    expect(t.saved).toHaveLength(0);
  });

  it('chỉ nhận kỳ từ 01/2027 tới hết tháng sau', () => {
    expect(assertPostablePeriod('2027-02', '2027-01-20')).toBe('2027-02-01');
    expect(() => assertPostablePeriod('2026-12', '2027-01-20')).toThrow();
    expect(() => assertPostablePeriod('2027-03', '2027-01-20')).toThrow();
  });
});
