import {
  buildGarageReconSnapshot,
  voucherTexts,
} from './garage-recon-snapshot.helper';
import { reconCase, reconVoucher } from '../testing/garage-recon.fixtures';

describe('buildGarageReconSnapshot', () => {
  it('mỗi PDV: phiếu có sẵn rồi 2 dòng trống, khóa dòng liên tục', () => {
    const { snapshot, sheet } = buildGarageReconSnapshot({
      cases: [reconCase(), reconCase({ id: 'c2', code: 'GR-PDV-002' })],
      vouchers: [reconVoucher()],
    });
    expect(snapshot.rows.map((r) => [r.key, r.caseId, r.voucherId])).toEqual([
      [1, 'c1', 'v1'],
      [2, 'c1', null],
      [3, 'c1', null],
      [4, 'c2', null],
      [5, 'c2', null],
    ]);
    expect(sheet[0]).toMatchObject({
      caseCode: 'GR-PDV-001',
      voucherCode: 'PT-001',
      type: 'Thu',
      payer: 'KH',
      partner: 'Anh A',
      amount: 300,
      status: 'Đã thu chi',
      rowKey: 1,
    });
    expect(sheet[1]).toMatchObject({ caseCode: 'GR-PDV-001', voucherCode: '' });
    expect(sheet[1].type).toBeUndefined();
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
