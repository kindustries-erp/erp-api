import { toFinanceCompareEntries } from './reconciliation-finance-compare.helper';

const change = {
  id: 'x',
  kind: 'LINK_ADD',
  entityId: 'e1',
  linkId: 'l1',
  field: null,
  before: '0.00',
  current: '500.00',
  after: '1000.00',
  beforeLabel: null,
  currentLabel: null,
  afterLabel: null,
  entityCode: 'CSH-1',
  linkCode: 'C26TGA-2335 · còn 275.171',
  applied: true,
};

describe('toFinanceCompareEntries', () => {
  it('lô ghi: giá trị trước là số hệ thống lúc ghi; mã hóa đơn bỏ phần còn lại; bỏ dòng không ghi', () => {
    expect(
      toFinanceCompareEntries({
        kind: 'UPLOAD',
        changes: [change, { ...change, applied: false }],
      }),
    ).toEqual([
      expect.objectContaining({
        key: 'e1|l1|',
        linkCode: 'C26TGA-2335',
        money: true,
        before: '500.00',
        after: '1000.00',
      }),
    ]);
  });

  it('lô hoàn tác đã lưu đảo chiều: lấy thẳng before', () => {
    const [row] = toFinanceCompareEntries({
      kind: 'REVERT',
      changes: [
        { ...change, before: '1000.00', after: '500.00', current: '500.00' },
      ],
    });
    expect(row).toMatchObject({ before: '1000.00', after: '500.00' });
  });
});
