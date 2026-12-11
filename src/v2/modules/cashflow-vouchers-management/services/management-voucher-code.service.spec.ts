import type { EntityManager } from 'typeorm';

import {
  ManagementVoucherCodeService,
  managementCodePrefix,
} from './management-voucher-code.service';

function managerWith(count: number, taken: string[]) {
  const query = jest.fn((sql: string, params: unknown[]) => {
    if (sql.includes('count(*)')) return Promise.resolve([{ count }]);
    return Promise.resolve(
      taken.includes(params[0] as string) ? [{ '?column?': 1 }] : [],
    );
  });
  return { manager: { query } as unknown as EntityManager, query };
}

describe('managementCodePrefix', () => {
  it('ghép tiền tố theo nguồn và ngày VN', () => {
    expect(managementCodePrefix('BANK', '2026-12-10')).toBe('BNK-20261210');
    expect(managementCodePrefix('CASH', '2026-12-10T08:00:00')).toBe(
      'CSH-20261210',
    );
  });
});

describe('ManagementVoucherCodeService', () => {
  const service = new ManagementVoucherCodeService();

  it('cấp số kế tiếp sau số dòng đã có trong ngày', async () => {
    const { manager, query } = managerWith(3, []);
    await expect(service.next(manager, 'CASH', '2026-12-10')).resolves.toBe(
      'CSH-20261210-0004',
    );
    expect(query.mock.calls[0][1]).toEqual(['CSH-20261210-%']);
  });

  it('bỏ qua mã đã tồn tại trong DB', async () => {
    const { manager } = managerWith(1, [
      'BNK-20261210-0002',
      'BNK-20261210-0003',
    ]);
    await expect(service.next(manager, 'BANK', '2026-12-10')).resolves.toBe(
      'BNK-20261210-0004',
    );
  });

  it('bỏ qua mã đã cấp trong cùng lô và ghi nhận mã mới vào reserved', async () => {
    const { manager } = managerWith(0, []);
    const reserved = new Set<string>();
    const first = await service.next(manager, 'BANK', '2026-12-10', reserved);
    const second = await service.next(manager, 'BANK', '2026-12-10', reserved);
    expect([first, second]).toEqual(['BNK-20261210-0001', 'BNK-20261210-0002']);
    expect(reserved.size).toBe(2);
  });
});
