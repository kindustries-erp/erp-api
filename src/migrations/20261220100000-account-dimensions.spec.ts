import { QueryRunner } from 'typeorm';

import { AccountDimensions20261220100000 } from './20261220100000-account-dimensions';

describe('AccountDimensions20261220100000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn(() => Promise.resolve([]));
    await new AccountDimensions20261220100000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map((c: unknown[]) => c[0] as string);
  };

  it('up() chỉ thêm cột cho phép rỗng hoặc có mặc định', async () => {
    const sql = (await run('up')).join('\n');
    expect(sql).toContain(
      'ADD COLUMN IF NOT EXISTS "branch_no" character varying(2)',
    );
    expect(sql).toContain('"is_split" boolean NOT NULL DEFAULT false');
    expect(sql).toContain('"is_postable" boolean NOT NULL DEFAULT true');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "base_account_id" uuid');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "invoice_flag" smallint');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "has_invoice" boolean');
    // Cột chiều và mã số chi nhánh phải cho phép rỗng: dữ liệu cũ không có giá trị.
    expect(sql).not.toMatch(
      /ADD COLUMN IF NOT EXISTS "(base_account_id|branch_id|branch_no|invoice_flag|has_invoice)"[^,\n]*NOT NULL/,
    );
  });

  it('up() đặt unique từng phần cho mã số chi nhánh và bộ chiều tài khoản', async () => {
    const sql = (await run('up')).join('\n');
    expect(sql).toMatch(
      /UQ_branches_management_branch_no"[\s\S]*"is_deleted" = false AND "branch_no" IS NOT NULL/,
    );
    expect(sql).toMatch(
      /UQ_chart_of_accounts_management_dimension"[\s\S]*\("base_account_id", "branch_id", "invoice_flag"\)[\s\S]*"base_account_id" IS NOT NULL/,
    );
    expect(sql).toContain('"invoice_flag" IN (0, 1)');
  });

  it('up() tạo bảng nhóm hàng và cột ghi đè trên mã hàng', async () => {
    const sql = (await run('up')).join('\n');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "item_groups_garage"');
    expect(sql).toContain('UQ_item_groups_garage_group_code');
    expect(sql).toMatch(
      /ALTER TABLE "items_garage"[\s\S]*"inventory_account_id" uuid[\s\S]*"cogs_account_id" uuid/,
    );
  });

  it('không đụng bảng V1', async () => {
    const sql = [...(await run('up')), ...(await run('down'))].join('\n');
    expect(sql).not.toContain('erp_');
  });

  it('down() gỡ đủ những gì up() thêm', async () => {
    const sql = (await run('down')).join('\n');
    for (const name of [
      '"branch_no"',
      '"is_split"',
      '"is_postable"',
      '"base_account_id"',
      '"has_invoice"',
      'UQ_branches_management_branch_no',
      'UQ_chart_of_accounts_management_dimension',
      'FK_chart_of_accounts_management_base_account',
      'DROP TABLE IF EXISTS "item_groups_garage"',
    ]) {
      expect(sql).toContain(name);
    }
    expect(sql).toMatch(
      /"journal_entry_lines_finance" DROP COLUMN IF EXISTS "invoice_flag"/,
    );
  });
});
