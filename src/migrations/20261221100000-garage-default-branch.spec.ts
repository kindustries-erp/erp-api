import { QueryRunner } from 'typeorm';

import { GarageDefaultBranch20261221100000 } from './20261221100000-garage-default-branch';

describe('GarageDefaultBranch20261221100000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn((_sql: string, _params?: unknown[]) =>
      Promise.resolve([]),
    );
    await new GarageDefaultBranch20261221100000()[direction]({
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

  it('up() thêm cột, chỉ cho một chi nhánh mặc định và đánh dấu sẵn PQ', async () => {
    const calls = await run('up');
    expect(calls[0][0]).toContain(
      '"is_garage_default" boolean NOT NULL DEFAULT false',
    );
    expect(calls[1][0]).toMatch(/UNIQUE INDEX[\s\S]*"is_deleted" = false/);
    expect(calls[2][1]).toEqual(['PQ']);
  });

  it('up() giữ chi nhánh đang cấu hình qua env', async () => {
    process.env.GARAGE_DEFAULT_BRANCH_CODE = ' LVL ';
    expect((await run('up'))[2][1]).toEqual(['LVL']);
  });

  it('down() bỏ index rồi bỏ cột', async () => {
    const sql = (await run('down')).map(([s]) => s);
    expect(sql[0]).toContain('DROP INDEX');
    expect(sql[1]).toContain('DROP COLUMN "is_garage_default"');
  });
});
