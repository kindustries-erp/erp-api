import { QueryRunner } from 'typeorm';
import { AddPartyKeyDebtsGarage20261204100000 } from './20261204100000-add-party-key-debts-garage';

describe('AddPartyKeyDebtsGarage20261204100000', () => {
  const makeRunner = (rows: unknown[] = []) => {
    const query = jest.fn(() => Promise.resolve(rows));
    return { runner: { query } as unknown as QueryRunner, query };
  };
  const sqlOf = (query: jest.Mock) =>
    query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');

  it("up() thêm party_key mặc định '' rồi đổi khóa duy nhất có party_key", async () => {
    const { runner, query } = makeRunner();
    await new AddPartyKeyDebtsGarage20261204100000().up(runner);
    const sql = sqlOf(query);
    expect(sql).toContain(
      `ADD COLUMN IF NOT EXISTS "party_key" character varying(100) NOT NULL DEFAULT ''`,
    );
    expect(sql).toContain('DROP CONSTRAINT IF EXISTS "UQ_debts_garage_origin"');
    expect(sql).toContain(
      'UNIQUE ("source_type", "source_id", "direction", "party_type", "party_key")',
    );
    expect(sql).not.toMatch(/UPDATE|DELETE/);
  });

  it('down() từ chối khi đã có dòng tách theo party_key', async () => {
    const { runner } = makeRunner([{ n: 3 }]);
    await expect(
      new AddPartyKeyDebtsGarage20261204100000().down(runner),
    ).rejects.toThrow('Còn 3 dòng nợ có party_key');
  });

  it('down() trả khóa cũ rồi xóa cột khi mọi party_key rỗng', async () => {
    const { runner, query } = makeRunner([{ n: 0 }]);
    await new AddPartyKeyDebtsGarage20261204100000().down(runner);
    const sql = sqlOf(query);
    expect(sql).toContain(
      'UNIQUE ("source_type", "source_id", "direction", "party_type")',
    );
    expect(sql).toContain('DROP COLUMN IF EXISTS "party_key"');
  });
});
