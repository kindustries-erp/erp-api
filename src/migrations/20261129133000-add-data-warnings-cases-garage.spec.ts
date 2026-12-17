import { QueryRunner } from 'typeorm';
import { AddDataWarningsCasesGarage20261129133000 } from './20261129133000-add-data-warnings-cases-garage';

describe('AddDataWarningsCasesGarage20261129133000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn<Promise<unknown[]>, [string]>(() =>
      Promise.resolve([]),
    );
    await new AddDataWarningsCasesGarage20261129133000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map(([sql]) => sql);
  };

  it('up() chỉ thêm một cột bắt buộc, mặc định danh sách rỗng', async () => {
    expect(await run('up')).toEqual([
      `ALTER TABLE "cases_garage" ADD COLUMN IF NOT EXISTS "data_warnings" jsonb NOT NULL DEFAULT '[]'`,
    ]);
  });

  it('down() chỉ xóa cột đã thêm', async () => {
    expect(await run('down')).toEqual([
      'ALTER TABLE "cases_garage" DROP COLUMN IF EXISTS "data_warnings"',
    ]);
  });
});
