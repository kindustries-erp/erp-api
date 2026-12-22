import { QueryRunner } from 'typeorm';
import { AddIdempotencyRequestHash20261218180000 } from './20261218180000-add-idempotency-request-hash';

describe('AddIdempotencyRequestHash20261218180000', () => {
  const run = async (direction: 'up' | 'down') => {
    const query = jest.fn(() => Promise.resolve([]));
    await new AddIdempotencyRequestHash20261218180000()[direction]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');
  };

  it('up() thêm request_hash, down() gỡ đúng cột đó', async () => {
    const up = await run('up');
    expect(up).toContain('ALTER TABLE "idempotency_keys_flow"');
    expect(up).toContain('ADD COLUMN IF NOT EXISTS "request_hash" varchar(64)');
    expect(await run('down')).toContain('DROP COLUMN IF EXISTS "request_hash"');
  });
});
