import {
  buildChildCode,
  buildChildName,
  findSplitLeaves,
  planChildren,
  type DimensionAccountNode,
} from './account-dimension.helper';

const node = (
  id: string,
  accountCode: string,
  parentId: string | null,
  extra: Partial<DimensionAccountNode> = {},
): DimensionAccountNode => ({
  id,
  accountCode,
  accountName: `TK ${accountCode}`,
  accountType: 'ASSET',
  parentId,
  baseAccountId: null,
  ...extra,
});

describe('account-dimension.helper', () => {
  const tree = [
    node('156', '156', null),
    node('1561', '1561', '156'),
    node('1562', '1562', '156'),
    node('1563', '1563', '156'),
    node('131', '131', null),
  ];
  const branches = [
    { id: 'pq', code: 'PQ', branchNo: '01' },
    { id: 'dt', code: 'ĐT', branchNo: '02' },
  ];

  it('ghép mã <gốc><XX><Y>', () => {
    expect(buildChildCode('1561', '01', 1)).toBe('1561011');
    expect(buildChildCode(' 131 ', '02', 0)).toBe('131020');
  });

  it('từ chối mã số chi nhánh sai, cờ sai và mã dài quá 50 ký tự', () => {
    expect(() => buildChildCode('156', '1', 1)).toThrow(RangeError);
    expect(() => buildChildCode('156', 'AB', 1)).toThrow(RangeError);
    expect(() => buildChildCode('156', '01', 2 as never)).toThrow(RangeError);
    expect(() => buildChildCode('', '01', 1)).toThrow(RangeError);
    expect(() => buildChildCode('1'.repeat(48), '01', 1)).toThrow(RangeError);
    expect(buildChildCode('1'.repeat(47), '01', 1)).toHaveLength(50);
  });

  it('đặt tên con theo chi nhánh và hóa đơn, không vượt 255 ký tự', () => {
    expect(buildChildName('Giá mua hàng hóa', 'PQ', 1)).toBe(
      'Giá mua hàng hóa - PQ - Có HĐ',
    );
    expect(buildChildName('x'.repeat(300), 'PQ', 0)).toHaveLength(255);
  });

  it('tìm lá gốc dưới tài khoản mẹ, bỏ qua tài khoản con theo chiều', () => {
    const withChild = [
      ...tree,
      node('c1', '1561011', '1561', {
        baseAccountId: '1561',
        branchId: 'pq',
        invoiceFlag: 1,
      }),
    ];
    expect(findSplitLeaves('156', withChild).map((a) => a.id)).toEqual([
      '1561',
      '1562',
      '1563',
    ]);
    expect(findSplitLeaves('131', withChild).map((a) => a.id)).toEqual(['131']);
    expect(findSplitLeaves('none', withChild)).toEqual([]);
    expect(findSplitLeaves('c1', withChild)).toEqual([]);
  });

  it('sinh đủ lá × chi nhánh × Y với mã đúng', () => {
    const leaves = findSplitLeaves('156', tree);
    const plan = planChildren(leaves, branches, tree, new Set());
    expect(plan.toCreate).toHaveLength(12);
    expect(plan.skippedExisting).toBe(0);
    expect(plan.toCreate.slice(0, 4)).toEqual([
      expect.objectContaining({
        accountCode: '1561010',
        baseAccountId: '1561',
        branchId: 'pq',
        invoiceFlag: 0,
        accountType: 'ASSET',
      }),
      expect.objectContaining({ accountCode: '1561011', invoiceFlag: 1 }),
      expect.objectContaining({ accountCode: '1561020', branchId: 'dt' }),
      expect.objectContaining({ accountCode: '1561021' }),
    ]);
  });

  it('chạy lại không sinh trùng', () => {
    const leaves = findSplitLeaves('156', tree);
    const first = planChildren(leaves, branches, tree, new Set());
    const after = [
      ...tree,
      ...first.toCreate.map((c, i) =>
        node(`c${i}`, c.accountCode, c.baseAccountId, c),
      ),
    ];
    const again = planChildren(
      findSplitLeaves('156', after),
      branches,
      after,
      new Set(after.map((a) => a.accountCode)),
    );
    expect(again.toCreate).toEqual([]);
    expect(again.skippedExisting).toBe(12);
    expect(again.conflicts).toEqual([]);
  });

  it('chỉ sinh phần còn thiếu khi thêm chi nhánh mới', () => {
    const leaves = findSplitLeaves('131', tree);
    const existing = [
      ...tree,
      node('c0', '131010', '131', {
        baseAccountId: '131',
        branchId: 'pq',
        invoiceFlag: 0,
      }),
      node('c1', '131011', '131', {
        baseAccountId: '131',
        branchId: 'pq',
        invoiceFlag: 1,
      }),
    ];
    const plan = planChildren(leaves, branches, existing, new Set());
    expect(plan.skippedExisting).toBe(2);
    expect(plan.toCreate.map((c) => c.accountCode)).toEqual([
      '131020',
      '131021',
    ]);
  });

  it('báo xung đột khi mã định sinh đã thuộc tài khoản khác', () => {
    const plan = planChildren(
      findSplitLeaves('131', tree),
      branches,
      tree,
      new Set(['131011']),
    );
    expect(plan.conflicts).toEqual(['131011']);
    expect(plan.toCreate).toHaveLength(3);
  });
});
