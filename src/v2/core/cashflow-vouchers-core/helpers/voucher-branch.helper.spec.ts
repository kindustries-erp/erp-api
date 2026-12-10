import {
  applyVoucherBranchScope,
  normalizeBranchColumns,
  VOUCHER_BRANCH_BLANK,
} from './voucher-branch.helper';

describe('normalizeBranchColumns', () => {
  it('đưa branchId lên đầu và bỏ trùng', () => {
    expect(
      normalizeBranchColumns({ branchId: 'B2', branchIds: ['B1', 'B2', 'B1'] }),
    ).toEqual({ branchId: 'B2', branchIds: ['B2', 'B1'] });
  });

  it('thiếu branchId thì lấy phần tử đầu branchIds', () => {
    expect(normalizeBranchColumns({ branchIds: ['B3', 'B4'] })).toEqual({
      branchId: 'B3',
      branchIds: ['B3', 'B4'],
    });
  });

  it('không có chi nhánh nào thì null và mảng rỗng', () => {
    expect(normalizeBranchColumns({ branchId: null, branchIds: null })).toEqual(
      { branchId: null, branchIds: [] },
    );
    expect(normalizeBranchColumns({ branchIds: ['', 'B1'] })).toEqual({
      branchId: 'B1',
      branchIds: ['B1'],
    });
  });
});

describe('applyVoucherBranchScope', () => {
  const capture = () => {
    const calls: Array<[string, Record<string, unknown> | undefined]> = [];
    return {
      calls,
      qb: {
        andWhere: (c: string, p?: Record<string, unknown>) =>
          calls.push([c, p]),
      },
    };
  };

  it('không có điều kiện thì không lọc', () => {
    const { qb, calls } = capture();
    applyVoucherBranchScope(qb, 'v', {});
    applyVoucherBranchScope(qb, 'v', { branchIds: [] });
    expect(calls).toHaveLength(0);
  });

  it('một chi nhánh khớp cột chính hoặc phần tử của branchIds', () => {
    const { qb, calls } = capture();
    applyVoucherBranchScope(qb, 'v', { branchId: 'B1' }, 'branchId');
    expect(calls).toEqual([
      [
        '(v.branchId = :branchId OR CAST(:branchId AS uuid) = ANY(v.branchIds))',
        { branchId: 'B1' },
      ],
    ]);
  });

  it('danh sách chi nhánh giao mảng, __BLANK__ khớp phiếu chưa có chi nhánh', () => {
    const { qb, calls } = capture();
    applyVoucherBranchScope(qb, 'm', {
      branchIds: ['B1', VOUCHER_BRANCH_BLANK, 'B2'],
    });
    expect(calls).toEqual([
      [
        '(m.branchIds && CAST(:cf_branch_ids AS uuid[]) OR cardinality(m.branchIds) = 0)',
        { cf_branch_ids: ['B1', 'B2'] },
      ],
    ]);
  });

  it('chỉ __BLANK__ thì không truyền tham số mảng', () => {
    const { qb, calls } = capture();
    applyVoucherBranchScope(qb, 'm', { branchIds: [VOUCHER_BRANCH_BLANK] });
    expect(calls).toEqual([['(cardinality(m.branchIds) = 0)', {}]]);
  });
});
