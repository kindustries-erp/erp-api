import { assetRow, fakeManager } from '../testing/fake-manager';
import {
  createDraftAssets,
  releaseDraftAssets,
  unitCosts,
} from './asset-intake';

const accepted = {
  acceptance_id: 'n1',
  qty: '3',
  amount: '100',
  invoice_status: 'NONE',
  accepted_day: '2027-01-05',
  order_id: 'o1',
  branch_id: 'pq',
  asset_class: 'FIXED_ASSET',
  name: 'Máy',
  months: 60,
};

describe('asset-intake', () => {
  it('chia giá không mất đồng nào', () => {
    expect(unitCosts(100, 3)).toEqual([33, 33, 34]);
    expect(unitCosts(100.5, 1)).toEqual([100.5]);
  });

  it('mua ba cái ra ba thẻ nháp, mã nối tiếp mã đã có', async () => {
    const t = fakeManager({}, [
      ['proc_order_acceptances_erp', [accepted]],
      ['AS last', [{ last: 7 }]],
    ]);
    await expect(createDraftAssets(t.manager, 'o1', 'u')).resolves.toBe(3);
    expect(t.saved.map((a) => a.assetCode)).toEqual([
      'TSCD-20270105-008',
      'TSCD-20270105-009',
      'TSCD-20270105-010',
    ]);
    expect(t.saved[2]).toMatchObject({
      status: 'DRAFT',
      invoiceFlag: 0,
      originalCost: 34,
    });
  });

  it('hủy lần nhận: bỏ thẻ nháp, chặn khi có thẻ đã dùng hoặc có phiếu', async () => {
    const card = (status: 'DRAFT' | 'IN_USE') =>
      Object.assign(assetRow({ status }), { acceptanceId: 'n1' });
    const draft = card('DRAFT');
    await releaseDraftAssets(
      fakeManager({ FixedAsset: [draft] }).manager,
      'n1',
    );
    expect(draft.isDeleted).toBe(true);
    await expect(
      releaseDraftAssets(
        fakeManager({ FixedAsset: [card('IN_USE')] }).manager,
        'n1',
      ),
    ).rejects.toThrow('đã đưa vào sử dụng');
    await expect(
      releaseDraftAssets(
        fakeManager({ FixedAsset: [card('DRAFT')] }, [
          ['AS count', [{ count: 1 }]],
        ]).manager,
        'n1',
      ),
    ).rejects.toThrow('phiếu điều chỉnh');
  });
});
