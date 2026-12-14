import {
  planUnlinks,
  type UnlinkTarget,
  type UnlinkVoucherRow,
} from './garage-unlink-management.plan';
import { UNLINK_MANAGEMENT_TARGETS } from './garage-unlink-management.targets';

const target: UnlinkTarget = {
  voucherCode: 'PC-1',
  caseCode: 'C1',
  voucherType: 'PAYMENT',
  amount: 100,
  linkedTo: 'bank-1',
};

const row = (over: Partial<UnlinkVoucherRow> = {}): UnlinkVoucherRow => ({
  id: 'v1',
  voucherCode: 'PC-1',
  voucherType: 'PAYMENT',
  status: 'PAID',
  amount: 100,
  isDeleted: false,
  caseCode: 'C1',
  erpBankTransactionId: 'bank-1',
  cashflowManagementId: 'bank-1',
  ...over,
});

describe('planUnlinks', () => {
  it('gỡ khi phiếu PAID đang gắn đúng dòng dự kiến', () => {
    expect(planUnlinks([target], [row()])[0].action).toBe('UNLINK');
  });

  it('idempotent: phiếu chưa gắn dòng nào thì bỏ qua', () => {
    const [item] = planUnlinks(
      [target],
      [row({ erpBankTransactionId: null, cashflowManagementId: null })],
    );
    expect(item.action).toBe('SKIP_ALREADY');
  });

  it.each([
    ['không thấy phiếu', []],
    ['phiếu đã xóa', [row({ isDeleted: true })]],
    ['sai loại', [row({ voucherType: 'RECEIPT' })]],
    ['sai phiếu dịch vụ', [row({ caseCode: 'C9' })]],
    ['sai số tiền', [row({ amount: 101 })]],
    ['phiếu đã hủy', [row({ status: 'CANCELLED' })]],
    [
      'đang gắn dòng khác',
      [row({ cashflowManagementId: 'bank-9', erpBankTransactionId: 'bank-9' })],
    ],
  ])('lỗi khi %s', (_name, rows) => {
    expect(planUnlinks([target], rows as UnlinkVoucherRow[])[0].action).toBe(
      'ERROR',
    );
  });
});

describe('UNLINK_MANAGEMENT_TARGETS', () => {
  it('chỉ có PC-GARA-261020-978 gắn dòng POS 5f11da5e', () => {
    expect(UNLINK_MANAGEMENT_TARGETS).toHaveLength(1);
    expect(UNLINK_MANAGEMENT_TARGETS[0].voucherCode).toBe('PC-GARA-261020-978');
    expect(UNLINK_MANAGEMENT_TARGETS[0].linkedTo).toBe(
      '5f11da5e-80b8-4188-8934-e7e2979f6f8c',
    );
  });
});
