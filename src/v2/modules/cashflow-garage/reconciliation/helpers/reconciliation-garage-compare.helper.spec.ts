import { toGarageCompareEntries } from './reconciliation-garage-compare.helper';

const base = {
  applied: true,
  groupId: 'case1',
  caseCode: 'PDV-1',
  voucherCode: null,
  before: null,
  current: null,
  after: null,
};
const entries = (kind: 'UPLOAD' | 'REVERT', change: object) =>
  toGarageCompareEntries({ kind, changes: [{ ...base, ...change }] }).map(
    (e) => [e.key, e.linkCode, e.before, e.after],
  );

const changeInvoice = {
  kind: 'LINK_CHANGE',
  target: 'INVOICE',
  before: 'HD-1',
  current: 'HD-1',
  after: 'HD-2',
  debtId: 'd1',
  invoiceId: 'i2',
  invoiceAmount: 70,
  previous: {
    debtId: 'd1',
    invoiceId: 'i1',
    allocations: [
      { id: 'a', amount: 30 },
      { id: 'b', amount: 20 },
    ],
  },
};

describe('toGarageCompareEntries', () => {
  it('đổi hóa đơn: hóa đơn cũ bị gỡ, hóa đơn mới được gắn; hoàn tác thì ngược lại', () => {
    expect(entries('UPLOAD', changeInvoice)).toEqual([
      ['case1|invoice|d1:i1', 'HD-1', '50', null],
      ['case1|invoice|d1:i2', 'HD-2', null, '70'],
    ]);
    expect(entries('REVERT', changeInvoice)).toEqual([
      ['case1|invoice|d1:i1', 'HD-1', null, '50'],
      ['case1|invoice|d1:i2', 'HD-2', '70', null],
    ]);
  });

  it('tạo phiếu có gắn dòng tiền: một dòng phiếu, một dòng mã dòng tiền', () => {
    expect(
      entries('UPLOAD', {
        kind: 'CREATE',
        voucherId: 'v1',
        managementId: 'm1',
        draft: {
          amount: 1000,
          paymentContent: '1. KH thanh toán',
          managementCode: 'CSH-1',
        },
      }),
    ).toEqual([
      ['case1|voucher|v1', '1. KH thanh toán', null, '1000'],
      ['case1|managementCode|v1', '1. KH thanh toán', null, 'CSH-1'],
    ]);
  });

  it('đổi mã dòng tiền; hóa đơn chỉ liên kết thì không có số tiền', () => {
    expect(
      entries('UPLOAD', {
        kind: 'LINK_CHANGE',
        target: 'MANAGEMENT',
        voucherId: 'v1',
        voucherCode: 'PT-1',
        before: 'A',
        current: 'A',
        after: 'B',
      }),
    ).toEqual([['case1|managementCode|v1', 'PT-1', 'A', 'B']]);
    expect(
      entries('UPLOAD', {
        kind: 'LINK_ADD',
        target: 'INVOICE',
        invoiceId: 'i1',
        after: 'HD-1',
      }),
    ).toEqual([['case1|invoice|:i1', 'HD-1', null, 'LINKED']]);
  });
});
