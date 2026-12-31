import { QueryRunner } from 'typeorm';
import { CreateVatRateSettings20261231100000 } from './20261231100000-create-vat-rate-settings';

describe('CreateVatRateSettings20261231100000', () => {
  const run = async (step: 'up' | 'down') => {
    const query = jest.fn((_sql: string) => Promise.resolve([]));
    await new CreateVatRateSettings20261231100000()[step]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map((c) => c[0]).join('\n');
  };

  it('up() tạo bảng, mỗi ngày một mức, seed 8% rồi 10% và chạy lại không trùng', async () => {
    const sql = await run('up');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "vat_rate_settings"');
    expect(sql).toMatch(
      /UNIQUE INDEX[\s\S]*"effective_from"\) WHERE "is_deleted" = false/,
    );
    expect(sql).toContain("(8, '2025-07-01'), (10, '2027-01-01')");
    expect(sql).toContain('DO NOTHING');
  });

  it('down() xóa bảng', async () => {
    expect(await run('down')).toBe('DROP TABLE IF EXISTS "vat_rate_settings"');
  });
});
