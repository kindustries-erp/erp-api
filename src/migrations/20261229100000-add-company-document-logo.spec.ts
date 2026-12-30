import type { QueryRunner } from 'typeorm';
import { AddCompanyDocumentLogo20261229100000 } from './20261229100000-add-company-document-logo';

describe('AddCompanyDocumentLogo20261229100000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn((_sql: string) => Promise.resolve([]));
    await new AddCompanyDocumentLogo20261229100000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map(([sql]) => sql);
  };

  it('up() chỉ thêm cột cho phép trống, không sửa dữ liệu đang có', async () => {
    expect(await run('up')).toEqual([
      'ALTER TABLE "company_profile_management" ADD COLUMN IF NOT EXISTS "document_logo" text',
    ]);
  });

  it('down() gỡ đúng cột đã thêm', async () => {
    expect(await run('down')).toEqual([
      'ALTER TABLE "company_profile_management" DROP COLUMN IF EXISTS "document_logo"',
    ]);
  });
});
