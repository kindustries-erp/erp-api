import type { QueryRunner } from 'typeorm';
import { CreateBusinessPartnerScopesLinks20261224140000 } from './20261224140000-create-business-partner-scopes-links';

describe('CreateBusinessPartnerScopesLinks20261224140000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn(() => Promise.resolve([]));
    await new CreateBusinessPartnerScopesLinks20261224140000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');
  };

  it('up() tạo bảng phân hệ, bảng liên kết và hai cột đối tác, không ghi dữ liệu', async () => {
    const sql = await run('up');
    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS "business_partner_scopes_management"',
    );
    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS "business_partner_links_management"',
    );
    expect(sql).toContain('CHECK ("partner_id" < "related_partner_id")');
    expect(sql).toContain(
      'ALTER TABLE "journal_entry_lines_finance" ADD COLUMN IF NOT EXISTS "partner_id" uuid',
    );
    expect(sql).toContain(
      'ALTER TABLE "garage_customers" ADD COLUMN IF NOT EXISTS "business_partner_id" uuid',
    );
    expect(sql).not.toMatch(/INSERT INTO|UPDATE "|DELETE FROM/);
  });

  it('down() bỏ hai cột rồi xóa hai bảng mới, không đụng bảng đối tác', async () => {
    const sql = await run('down');
    expect(sql).toContain(
      'DROP TABLE IF EXISTS "business_partner_links_management"',
    );
    expect(sql).toContain(
      'DROP TABLE IF EXISTS "business_partner_scopes_management"',
    );
    expect(sql).not.toContain(
      'DROP TABLE IF EXISTS "business_partners_management"',
    );
  });
});
