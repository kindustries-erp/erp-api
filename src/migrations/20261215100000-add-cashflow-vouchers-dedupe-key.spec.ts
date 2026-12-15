import { QueryRunner } from 'typeorm';

import { AddCashflowVouchersDedupeKey20261215100000 } from './20261215100000-add-cashflow-vouchers-dedupe-key';

describe('AddCashflowVouchersDedupeKey20261215100000', () => {
  const row = (id: string, ref: string | null) => ({
    id,
    accountId: 'acc-1',
    referenceNumber: ref,
    transactedAt: new Date('2026-12-01T03:00:00Z'),
    debitAmount: '0.0000',
    creditAmount: '1000.0000',
    description: 'abc',
  });

  const run = async (rows: unknown[]) => {
    const query = jest.fn((sql: string, ..._args: unknown[]) =>
      Promise.resolve(sql.includes('SELECT id,') ? rows : []),
    );
    await new AddCashflowVouchersDedupeKey20261215100000().up({
      query,
    } as unknown as QueryRunner);
    return query;
  };

  it('up() thêm cột, backfill có hậu tố #n cho dòng giống hệt, rồi tạo unique từng phần', async () => {
    const query = await run([row('a', 'R1'), row('b', 'R1'), row('c', null)]);
    const sqls = query.mock.calls.map((c) => c[0] as string);
    expect(sqls[0]).toContain('ADD COLUMN IF NOT EXISTS "dedupe_key"');
    const update = query.mock.calls.find((c) =>
      (c[0] as string).startsWith('UPDATE'),
    ) as unknown as [string, [string[], string[]]];
    expect(update[1][0]).toEqual(['a', 'b', 'c']);
    expect(update[1][1][0]).toBe('REF_R1');
    expect(update[1][1][1]).toBe('REF_R1#1');
    expect(update[1][1][2]).toContain('2026-12-01T03:00:00.000Z_0_1000_abc');
    const last = sqls[sqls.length - 1];
    expect(last).toContain('CREATE UNIQUE INDEX');
    expect(last).toContain(
      'WHERE is_deleted = false AND dedupe_key IS NOT NULL',
    );
  });

  it('down() gỡ index rồi cột', async () => {
    const query = jest.fn((..._args: unknown[]) => Promise.resolve([]));
    await new AddCashflowVouchersDedupeKey20261215100000().down({
      query,
    } as unknown as QueryRunner);
    expect(query.mock.calls[0][0]).toContain('DROP INDEX');
    expect(query.mock.calls[1][0]).toContain('DROP COLUMN');
  });
});
