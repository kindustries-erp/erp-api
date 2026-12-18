import { QueryRunner } from 'typeorm';
import { CreateIdempotencyKeysFlow20261218090000 } from './20261218090000-create-idempotency-keys-flow';

describe('CreateIdempotencyKeysFlow20261218090000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn(() => Promise.resolve([]));
    await new CreateIdempotencyKeysFlow20261218090000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map((c: unknown[]) => c[0] as string);
  };

  it('up() tạo bảng khóa với khóa chính (operation, key) và index created_at', async () => {
    const sql = (await run('up')).join('\n');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "idempotency_keys_flow"');
    expect(sql).toContain('"operation" varchar(60) NOT NULL');
    expect(sql).toContain('"key" varchar(100) NOT NULL');
    expect(sql).toContain('"result" jsonb NOT NULL');
    expect(sql).toContain('PRIMARY KEY ("operation", "key")');
    expect(sql).toContain('IDX_idempotency_keys_flow_created');
  });

  it('down() xóa index trước rồi xóa bảng', async () => {
    const calls = await run('down');
    expect(calls).toHaveLength(2);
    expect(calls[0]).toContain(
      'DROP INDEX IF EXISTS "IDX_idempotency_keys_flow_created"',
    );
    expect(calls[1]).toContain('DROP TABLE IF EXISTS "idempotency_keys_flow"');
  });
});
