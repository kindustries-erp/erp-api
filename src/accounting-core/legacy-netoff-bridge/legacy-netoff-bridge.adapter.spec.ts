import type { EntityManager } from 'typeorm';

import { NetoffLedgerAdapter } from '@/v2/modules/netoff-flow-finance/adapters/netoff-ledger.adapter';

import { LegacyNetoffBridgeAdapter } from './legacy-netoff-bridge.adapter';
import {
  DELETE_LEGACY_PAIR_SQL,
  UPSERT_LEGACY_PAIR_SQL,
} from './legacy-netoff-bridge.sql';

describe('cầu sang V1', () => {
  it('soi tổng còn hiệu lực của cặp; tổng 0 thì chỉ xóa', async () => {
    const calls: [string, unknown[]][] = [];
    let active: { amount: string }[] = [{ amount: '0.10' }, { amount: '0.20' }];
    const manager = {
      find: jest.fn(async () => active),
      query: jest.fn(async (sql: string, params: unknown[]) => {
        calls.push([sql, params]);
      }),
    } as unknown as EntityManager;
    const bridge = new LegacyNetoffBridgeAdapter(new NetoffLedgerAdapter());
    const pair = { sourceId: 'v1', targetType: 'INVOICE', targetId: 'i1' };

    await bridge.mirror(manager, [pair]);
    expect(calls).toEqual([
      [DELETE_LEGACY_PAIR_SQL, ['v1', 'i1', 0.3]],
      [UPSERT_LEGACY_PAIR_SQL, ['v1', 'i1', 0.3]],
    ]);

    calls.length = 0;
    active = [];
    await bridge.mirror(manager, [pair]);
    expect(calls).toEqual([[DELETE_LEGACY_PAIR_SQL, ['v1', 'i1', 0]]]);
  });

  it('cặp lệch: đảo dòng sổ cũ rồi ghi một dòng LEGACY bằng tổng V1', async () => {
    const reverse = jest.fn();
    const save = jest.fn();
    const manager = {
      query: jest.fn(async () => [
        {
          source_id: 'v1',
          target_id: 'i1',
          legacy_amount: 70,
          ledger_amount: 90,
          ledger_ids: ['a1'],
        },
      ]),
      create: (_e: unknown, row: object) => row,
      save,
    } as unknown as EntityManager;
    const bridge = new LegacyNetoffBridgeAdapter({
      reverse,
    } as unknown as NetoffLedgerAdapter);

    const synced = await bridge.syncBeforeWrite(manager, {
      sourceIds: ['v1'],
      targetIds: new Map([['INVOICE', ['i1']]]),
    });

    expect(synced).toBe(1);
    expect(reverse).toHaveBeenCalledWith(manager, ['a1'], expect.anything());
    expect(save.mock.calls[0][1]).toMatchObject({
      amount: '70.00',
      origin: 'LEGACY',
      pool: 'INVOICE',
    });
  });
});
