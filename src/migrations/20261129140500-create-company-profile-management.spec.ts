import { QueryRunner } from 'typeorm';
import { CreateCompanyProfileManagement20261129140500 } from './20261129140500-create-company-profile-management';

describe('CreateCompanyProfileManagement20261129140500', () => {
  const makeRunner = () => {
    const query = jest.fn(() => Promise.resolve([]));
    return { runner: { query } as unknown as QueryRunner, query };
  };
  const sqlOf = (query: jest.Mock) =>
    query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');

  it('up() tạo bảng company_profile_management với extra_data, short_name, is_deleted và backfill', async () => {
    const { runner, query } = makeRunner();
    await new CreateCompanyProfileManagement20261129140500().up(runner);
    const sql = sqlOf(query);

    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS "company_profile_management"',
    );
    expect(sql).toContain('"short_name" character varying(100)');
    expect(sql).toContain('"extra_data" jsonb NOT NULL DEFAULT \'{}\'::jsonb');
    expect(sql).toContain(`CHECK (jsonb_typeof("extra_data") = 'object')`);
    expect(sql).toContain('"is_deleted" boolean NOT NULL DEFAULT false');
    expect(sql).toContain('IDX_company_profile_management_is_deleted');
    expect(sql).toContain('INSERT INTO "company_profile_management"');
    expect(sql).toContain('FROM "company_profile"');
    expect(sql).not.toContain('gdt_portal');
  });

  it('down() xóa index và bảng company_profile_management', async () => {
    const { runner, query } = makeRunner();
    await new CreateCompanyProfileManagement20261129140500().down(runner);
    const sql = sqlOf(query);

    expect(sql).toContain(
      'DROP INDEX IF EXISTS "IDX_company_profile_management_is_deleted"',
    );
    expect(sql).toContain('DROP TABLE IF EXISTS "company_profile_management"');
  });
});
