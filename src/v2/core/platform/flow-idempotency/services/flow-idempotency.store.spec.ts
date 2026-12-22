import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import type { IdempotencyClaim } from '../contracts/flow-idempotency.contract';
import { FlowIdempotencyStore } from './flow-idempotency.store';

const claim: IdempotencyClaim = {
  operation: 'netoff.apply',
  key: 'k1',
  actorId: 'u1',
  requestHash: 'h1',
};

function setup(...results: unknown[][]) {
  const query = jest.fn<Promise<unknown>, [string, unknown[]]>();
  results.forEach((r) => query.mockResolvedValueOnce(r));
  return {
    query,
    manager: { query } as unknown as EntityManager,
    store: new FlowIdempotencyStore(),
  };
}

describe('FlowIdempotencyStore', () => {
  it('khóa mới: ghi dòng khóa, trả null, không đọc lại', async () => {
    const { store, manager, query } = setup([{ key: 'k1' }]);
    await expect(store.claim(manager, claim)).resolves.toBeNull();
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][0]).toContain(
      'ON CONFLICT (operation, key) DO NOTHING',
    );
    expect(query.mock.calls[0][1]).toEqual(['netoff.apply', 'k1', 'u1', 'h1']);
  });

  it('khóa đã có, cùng người và cùng nội dung: trả kết quả đã lưu', async () => {
    const result = { data: 1 };
    const { store, manager } = setup(
      [],
      [{ actor_id: 'u1', request_hash: 'h1', result }],
    );
    await expect(store.claim(manager, claim)).resolves.toBe(result);
  });

  it.each([
    ['khác nội dung', [{ actor_id: 'u1', request_hash: 'h2', result: {} }]],
    ['khác người gửi', [{ actor_id: 'u2', request_hash: 'h1', result: {} }]],
    ['không đọc lại được dòng khóa', []],
  ])('%s: 409', async (_name, rows) => {
    const { store, manager } = setup([], rows);
    await expect(store.claim(manager, claim)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('lưu kết quả dạng JSON cho đúng khóa', async () => {
    const { store, manager, query } = setup([]);
    await store.save(manager, claim, { data: [1] });
    expect(query.mock.calls[0][1]).toEqual([
      'netoff.apply',
      'k1',
      '{"data":[1]}',
    ]);
  });
});
