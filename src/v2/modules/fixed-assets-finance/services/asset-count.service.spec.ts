import { fakeManager } from '../testing/fake-manager';
import { AssetCountService } from './asset-count.service';

jest.mock('@/common/numbering/document-numbering', () => ({
  nextDocumentNo: jest.fn().mockResolvedValue('KKTS-001'),
}));
jest.mock('@/v2/core/platform/branches', () => ({
  assertBranchExists: jest.fn(),
}));

const HEADER: [string, unknown[]] = ['count_no', [{ id: 'k1' }]];
const count = (status = 'DRAFT') => ({ id: 'k1', status, isDeleted: false });
const lines = (...results: (string | null)[]) =>
  results.map((result, i) => ({ id: `l${i}`, countId: 'k1', result }));
const setup = (
  rows: Parameters<typeof fakeManager>[0],
  sql: Parameters<typeof fakeManager>[1] = [HEADER],
) => {
  const db = fakeManager(rows, sql);
  return { ...db, service: new AssetCountService(db.dataSource) };
};

describe('AssetCountService', () => {
  it('lập biên bản lấy tài sản đang dùng; chi nhánh trống thì từ chối', async () => {
    const ok = setup({}, [['WITH rows', [{ count: 2 }]], HEADER]);
    await expect(
      ok.service.create({ countDate: '2026-12-01' }, 'pq', 'u'),
    ).resolves.toMatchObject({ id: 'k1' });
    expect(ok.saved[0]).toMatchObject({ branchId: 'pq', status: 'DRAFT' });
    await expect(
      setup({}).service.create({ countDate: '2026-12-01' }, 'pq', 'u'),
    ).rejects.toThrow('chưa có tài sản');
    await expect(
      ok.service.create({ countDate: '2026-12-01' }, undefined, 'u'),
    ).rejects.toThrow('chọn chi nhánh');
  });

  it('không nhận dòng của biên bản khác', async () => {
    const t = setup({
      FixedAssetCount: [count()],
      FixedAssetCountLine: lines(null),
    });
    await t.service.saveLines('k1', {
      lines: [{ id: 'l0', result: 'OK' }],
    } as never);
    await expect(
      t.service.saveLines('k1', { lines: [{ id: 'la' }] } as never),
    ).rejects.toThrow('không thuộc phiếu');
  });

  it('chốt khi đã kiểm đủ; chốt rồi thì không sửa, không xóa', async () => {
    const left = setup({
      FixedAssetCount: [count()],
      FixedAssetCountLine: lines('OK', null),
    });
    await expect(left.service.close('k1', 'u')).rejects.toThrow('Còn 1');
    const row = count();
    const t = setup({
      FixedAssetCount: [row],
      FixedAssetCountLine: lines('OK', 'MISSING'),
    });
    await t.service.close('k1', 'u');
    expect(row).toMatchObject({ status: 'CLOSED', closedBy: 'u' });
    await expect(t.service.remove('k1')).rejects.toThrow('đã chốt');
  });
});
