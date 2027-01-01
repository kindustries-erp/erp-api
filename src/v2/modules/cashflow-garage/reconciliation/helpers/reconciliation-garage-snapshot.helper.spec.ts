import {
  buildReconciliationGarageSnapshot,
  voucherTexts,
} from './reconciliation-garage-snapshot.helper';
import {
  reconCase,
  reconVoucher,
} from '../testing/reconciliation-garage.fixtures';

describe('buildReconciliationGarageSnapshot', () => {
  it('mỗi phiếu thu chi một dòng có khóa, mọi PDV đều có trong ảnh chụp', () => {
    const snapshot = buildReconciliationGarageSnapshot(
      [reconCase(), reconCase({ id: 'c2', code: 'GR-PDV-002' })],
      [reconVoucher(), reconVoucher({ voucherId: 'v2', caseId: 'c2' })],
    );
    expect(snapshot.rows.map((r) => [r.key, r.caseId, r.voucherId])).toEqual([
      [1, 'c1', 'v1'],
      [2, 'c2', 'v2'],
    ]);
    expect(snapshot.rows[0]).toMatchObject({
      voucherCode: 'PT-001',
      texts: { type: 'Thu', payer: 'KH', partner: 'Anh A', amount: 300 },
    });
    expect(Object.keys(snapshot.cases)).toEqual(['c1', 'c2']);
  });

  it('phiếu chi không ghi bên trả; trạng thái hủy có nhãn riêng', () => {
    expect(
      voucherTexts(
        reconVoucher({
          voucherType: 'PAYMENT',
          payerType: 'KH',
          status: 'CANCELLED',
        }),
      ),
    ).toMatchObject({ type: 'Chi', payer: '', status: 'Đã hủy' });
  });
});
