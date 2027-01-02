import { QueryRunner } from 'typeorm';
import { CreateBranchUnits20270105100000 } from './20270105100000-create-branch-units';

describe('CreateBranchUnits20270105100000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn((_sql: string, _params?: unknown[]) =>
      Promise.resolve([]),
    );
    await new CreateBranchUnits20270105100000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls;
  };
  const saved = process.env.GARAGE_DEFAULT_BRANCH_CODE;

  beforeEach(() => {
    delete process.env.GARAGE_DEFAULT_BRANCH_CODE;
  });
  afterAll(() => {
    if (saved === undefined) delete process.env.GARAGE_DEFAULT_BRANCH_CODE;
    else process.env.GARAGE_DEFAULT_BRANCH_CODE = saved;
  });

  it('up() tạo bảng và điền Garage theo chi nhánh đang chọn, chưa chọn thì mã PQ', async () => {
    const calls = await run('up');
    expect(calls[0][0]).toMatch(
      /"unit_key" varchar\(32\) PRIMARY KEY[\s\S]*REFERENCES "branches_management"/,
    );
    expect(calls[1][0]).toContain('ORDER BY "is_garage_default" DESC LIMIT 1');
    expect(calls[1][1]).toEqual(['PQ']);
  });

  it('up() điền Đào Trí và Lê Văn Lương theo mã, bỏ chi nhánh đã xóa', async () => {
    const sql = (await run('up'))[2][0];
    expect(sql).toContain("('dao-tri', 'ĐT'), ('le-van-luong', 'LVL')");
    expect(sql).toContain('"is_deleted" = false');
  });

  it('down() chỉ bỏ bảng mới', async () => {
    const calls = await run('down');
    expect(calls).toHaveLength(1);
    expect(calls[0][0]).toBe('DROP TABLE "branch_units_management"');
  });
});
