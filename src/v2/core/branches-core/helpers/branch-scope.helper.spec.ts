import type { SelectQueryBuilder } from 'typeorm';
import { BadRequestException } from '@nestjs/common';
import {
  applyBranchScope,
  assertBranchIdsExist,
  assertErpBranchExists,
  branchWhere,
  findBranchSummaries,
} from './branch-scope.helper';

describe('applyBranchScope', () => {
  const makeQb = () => {
    const qb = {
      andWhere: jest.fn(),
    } as unknown as SelectQueryBuilder<object> & {
      andWhere: jest.Mock;
    };
    qb.andWhere.mockReturnValue(qb);
    return qb;
  };

  it('không thêm điều kiện khi không có branchId', () => {
    const qb = makeQb();
    expect(applyBranchScope(qb, 'c')).toBe(qb);
    applyBranchScope(qb, 'c', null);
    expect(qb.andWhere).not.toHaveBeenCalled();
  });

  it('lọc alias.branch_id bằng tham số bind', () => {
    const qb = makeQb();
    applyBranchScope(qb, 'c', 'b-1');
    expect(qb.andWhere).toHaveBeenCalledWith('c.branch_id = :scopeBranchId', {
      scopeBranchId: 'b-1',
    });
    applyBranchScope(qb, 'd', 'b-2', 'debtBranch');
    expect(qb.andWhere).toHaveBeenLastCalledWith('d.branch_id = :debtBranch', {
      debtBranch: 'b-2',
    });
  });
});

describe('branchWhere', () => {
  it('trả điều kiện khi có chi nhánh, rỗng khi không', () => {
    expect(branchWhere('b-1')).toEqual({ branchId: 'b-1' });
    expect(branchWhere(undefined)).toEqual({});
  });
});

describe('assertErpBranchExists', () => {
  it('không có branchId thì không truy vấn', async () => {
    const m = { query: jest.fn() };
    await assertErpBranchExists(m, undefined);
    expect(m.query).not.toHaveBeenCalled();
  });

  it('chi nhánh có thì qua, không có thì 400', async () => {
    const m = { query: jest.fn().mockResolvedValueOnce([{ '?column?': 1 }]) };
    await expect(assertErpBranchExists(m, 'b1')).resolves.toBeUndefined();
    expect(m.query.mock.calls[0][1]).toEqual(['b1']);
    m.query.mockResolvedValueOnce([]);
    await expect(assertErpBranchExists(m, 'b-x')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

describe('findBranchSummaries / assertBranchIdsExist', () => {
  const B1 = '11111111-1111-4111-8111-111111111111';
  const B2 = '22222222-2222-4222-8222-222222222222';
  const manager = (rows: unknown[]) => ({
    query: jest.fn().mockResolvedValue(rows),
  });

  it('không gọi DB khi mảng rỗng', async () => {
    const m = manager([]);
    expect(await findBranchSummaries(m, [])).toEqual(new Map());
    await expect(assertBranchIdsExist(m, [])).resolves.toBeUndefined();
    await expect(assertBranchIdsExist(m, undefined)).resolves.toBeUndefined();
    expect(m.query).not.toHaveBeenCalled();
  });

  it('nạp một lần theo mảng id (bỏ trùng), chỉ chi nhánh chưa xóa', async () => {
    const m = manager([{ id: B1, code: 'ĐT', name: 'Đào Trí' }]);
    const map = await findBranchSummaries(m, [B1, B1, B2]);
    expect(m.query).toHaveBeenCalledWith(
      expect.stringContaining('id = ANY($1::uuid[]) AND is_deleted = false'),
      [[B1, B2]],
    );
    expect(map.get(B1)?.code).toBe('ĐT');
    expect(map.has(B2)).toBe(false);
  });

  it('thiếu chi nhánh nào thì 400', async () => {
    await expect(
      assertBranchIdsExist(manager([{ id: B1, code: 'ĐT', name: 'x' }]), [
        B1,
        B2,
      ]),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      assertBranchIdsExist(manager([{ id: B1, code: 'ĐT', name: 'x' }]), [B1]),
    ).resolves.toBeUndefined();
  });
});
