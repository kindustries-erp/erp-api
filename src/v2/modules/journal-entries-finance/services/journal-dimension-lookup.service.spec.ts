import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import {
  JournalDimensionLookupService,
  withDimensionWarning,
} from './journal-dimension-lookup.service';

const rows = [
  { id: '1561', accountCode: '1561', baseAccountId: null, isPostable: false },
  {
    id: 'c-pq-1',
    accountCode: '1561011',
    baseAccountId: '1561',
    branchId: 'pq',
    invoiceFlag: 1,
    isActive: true,
  },
  {
    id: 'c-pq-0',
    accountCode: '1561010',
    baseAccountId: '1561',
    branchId: 'pq',
    invoiceFlag: 0,
    isActive: false,
  },
];

const managerOf = (found: object[]) =>
  ({
    getRepository: () => ({ find: jest.fn().mockResolvedValue(found) }),
  }) as unknown as EntityManager;

const line = (
  accountId: string,
  branchId: string | null,
  invoiceFlag: number | null,
) => ({
  accountId,
  debit: 100,
  credit: 0,
  description: '',
  branchId,
  invoiceFlag,
});

describe('JournalDimensionLookupService', () => {
  const service = new JournalDimensionLookupService();

  it('dựng bảng tra: tài khoản gốc đã tách, con đang dùng, con → gốc', async () => {
    const lookup = await service.load(managerOf(rows));
    expect([...lookup.splitBaseIds]).toEqual(['1561']);
    expect([...lookup.childIdByKey.values()]).toEqual(['c-pq-1']);
    expect(lookup.baseIdByChild.get('c-pq-0')).toBe('1561');
    expect(lookup.dimensionByChild.get('c-pq-1')).toEqual({
      accountCode: '1561011',
      branchId: 'pq',
      invoiceFlag: 1,
    });
  });

  it('đổi tài khoản gốc sang con; con đã ngừng dùng thì báo thiếu', async () => {
    const manager = managerOf(rows);
    await expect(
      service.resolve(manager, [line('1561', 'pq', 1)]),
    ).resolves.toMatchObject({
      lines: [{ accountId: 'c-pq-1' }],
      missing: false,
    });
    await expect(
      service.resolve(manager, [line('1561', 'pq', 0)]),
    ).resolves.toMatchObject({ lines: [{ accountId: '1561' }], missing: true });
  });

  it('không tài khoản nào tách thì giữ nguyên dòng', async () => {
    const input = [line('1561', null, null)];
    await expect(service.resolve(managerOf([]), input)).resolves.toEqual({
      lines: input,
      missing: false,
    });
  });

  it('toBase đưa dòng ở tài khoản con về tài khoản gốc', async () => {
    await expect(
      service.toBase(managerOf(rows), [line('c-pq-1', 'pq', 1)]),
    ).resolves.toMatchObject([{ accountId: '1561' }]);
  });

  it('nhập tay: từ chối tài khoản đã tách và tài khoản con sai chi nhánh', async () => {
    const manager = managerOf(rows);
    await expect(
      service.alignManual(manager, [line('1561', 'pq', 1)]),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.alignManual(manager, [line('c-pq-1', 'dt', 1)]),
    ).rejects.toThrow('1561011');
  });

  it('nhập tay: dòng ở tài khoản con nhận chi nhánh và cờ của tài khoản con', async () => {
    await expect(
      service.alignManual(managerOf(rows), [
        line('c-pq-1', null, null),
        line('6428', 'dt', null),
      ]),
    ).resolves.toMatchObject([
      { accountId: 'c-pq-1', branchId: 'pq', invoiceFlag: 1 },
      { accountId: '6428', branchId: 'dt', invoiceFlag: null },
    ]);
  });

  it('withDimensionWarning thêm, gỡ cảnh báo và không lặp', () => {
    expect(withDimensionWarning(['NO_RULE'], true)).toEqual([
      'NO_RULE',
      'CHILD_ACCOUNT_MISSING',
    ]);
    expect(
      withDimensionWarning(['CHILD_ACCOUNT_MISSING', 'NO_RULE'], true),
    ).toEqual(['NO_RULE', 'CHILD_ACCOUNT_MISSING']);
    expect(withDimensionWarning(['CHILD_ACCOUNT_MISSING'], false)).toEqual([]);
  });
});
