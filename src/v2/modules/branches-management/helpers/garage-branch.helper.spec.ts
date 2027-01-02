import { BadRequestException } from '@nestjs/common';
import {
  fillGarageBranch,
  resolveGarageBranch,
  resolveGarageBranchId,
} from './garage-branch.helper';

const db = (rows: unknown[]) => ({ query: jest.fn().mockResolvedValue(rows) });
const PQ = { id: 'pq', name: 'Phổ Quang' };

describe('garage-branch.helper', () => {
  afterEach(() => {
    delete process.env.GARAGE_DEFAULT_BRANCH_CODE;
  });

  it('trống thì lấy chi nhánh được chọn, chưa chọn thì theo mã PQ', async () => {
    const m = db([PQ]);
    await expect(resolveGarageBranch(m, null)).resolves.toEqual({
      branchId: 'pq',
      branchName: 'Phổ Quang',
    });
    expect(m.query).toHaveBeenCalledWith(
      expect.stringMatching(
        /unit_key = 'garage'[\s\S]*b\.code = \$1[\s\S]*ORDER BY \(u\.unit_key IS NOT NULL\) DESC/,
      ),
      ['PQ'],
    );
  });

  it('đổi được mã mặc định qua env', async () => {
    process.env.GARAGE_DEFAULT_BRANCH_CODE = 'LVL';
    const m = db([{ id: 'lvl', name: 'Lê Văn Lương' }]);
    await resolveGarageBranch(m);
    expect(m.query).toHaveBeenCalledWith(expect.any(String), ['LVL']);
  });

  it('có chọn chi nhánh thì tra theo id, không thay bằng mặc định', async () => {
    const m = db([{ id: 'dt', name: 'Đào Trí' }]);
    await expect(resolveGarageBranch(m, 'dt')).resolves.toEqual({
      branchId: 'dt',
      branchName: 'Đào Trí',
    });
    expect(m.query).toHaveBeenCalledWith(expect.stringContaining('id = $1'), [
      'dt',
    ]);
  });

  it('không có chi nhánh mặc định thì chỉ chỗ chọn', async () => {
    await expect(resolveGarageBranch(db([]))).rejects.toThrow(
      /Danh mục Chi nhánh/,
    );
    await expect(resolveGarageBranch(db([]), 'x')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('resolveGarageBranchId: đã có id thì không truy vấn', async () => {
    const m = db([PQ]);
    await expect(resolveGarageBranchId(m, 'dt')).resolves.toBe('dt');
    expect(m.query).not.toHaveBeenCalled();
    await expect(resolveGarageBranchId(m, null)).resolves.toBe('pq');
  });

  it('fillGarageBranch: giữ tên đã nhập, chỉ điền phần thiếu', async () => {
    const m = db([{ id: 'dt', name: 'Đào Trí' }]);
    await expect(
      fillGarageBranch(m, { branchId: 'dt', branchName: 'Xưởng ĐT' }),
    ).resolves.toEqual({ branchId: 'dt', branchName: 'Xưởng ĐT' });
    expect(m.query).not.toHaveBeenCalled();
    await expect(
      fillGarageBranch(m, { branchId: 'dt', branchName: null }),
    ).resolves.toEqual({ branchId: 'dt', branchName: 'Đào Trí' });
  });
});
