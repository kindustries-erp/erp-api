import type { EntityManager } from 'typeorm';

import { ManagementVoucherCodeService } from './management-voucher-code.service';

describe('ManagementVoucherCodeService', () => {
  it.each([
    ['BANK', 'BNK'],
    ['CASH', 'CSH'],
  ] as const)('khóa dãy số riêng của %s', async (source, key) => {
    const query = jest.fn().mockResolvedValue([]);
    await new ManagementVoucherCodeService().lockSeries(
      { query } as unknown as EntityManager,
      source,
    );
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('pg_advisory_xact_lock'),
      [key],
    );
  });

  it('đánh số tiếp theo trong ngày theo nguồn, bỏ mã đã có và mã đã cấp trong lô', async () => {
    const manager = {
      query: jest.fn((sql: string, params: unknown[]) => {
        if (sql.includes('count(*)')) return Promise.resolve([{ count: 2 }]);
        return Promise.resolve(params[0] === 'BNK-20261112-0003' ? [{}] : []);
      }),
    };
    const svc = new ManagementVoucherCodeService();
    const reserved = new Set(['BNK-20261112-0004']);
    await expect(
      svc.next(
        manager as unknown as EntityManager,
        'BANK',
        '2026-11-12',
        reserved,
      ),
    ).resolves.toBe('BNK-20261112-0005');
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('LIKE $1'),
      ['BNK-20261112-%'],
    );
    expect(reserved.has('BNK-20261112-0005')).toBe(true);
  });
});
