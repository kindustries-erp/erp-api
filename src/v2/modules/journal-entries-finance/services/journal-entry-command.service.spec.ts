import { BadRequestException, ConflictException } from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';
import { ChartOfAccount } from '@/v2/modules/chart-of-accounts-management/entities/chart-of-account.entity';
import { JournalEntryLineEntity } from '../entities/journal-entry-line.entity';
import { JournalEntryEntity } from '../entities/journal-entry.entity';
import { JournalEntryCommandService } from './journal-entry-command.service';

function setup(entry: Partial<JournalEntryEntity> | null, accounts = 2) {
  const entries = {
    findOne: jest.fn().mockResolvedValue(entry),
    update: jest.fn(),
    save: jest.fn((v: object) => Promise.resolve({ id: 'new', ...v })),
    create: jest.fn((v: object) => v),
  };
  const lines = {
    find: jest.fn().mockResolvedValue([]),
    delete: jest.fn(),
    insert: jest.fn(),
  };
  const chart = { count: jest.fn().mockResolvedValue(accounts) };
  const query = jest.fn((sql: string) =>
    Promise.resolve(sql.includes('max(') ? [{ last: 7 }] : []),
  );
  const manager = {
    getRepository: (target: unknown) =>
      target === JournalEntryEntity
        ? entries
        : target === JournalEntryLineEntity
          ? lines
          : target === ChartOfAccount
            ? chart
            : null,
    query,
  } as unknown as EntityManager;
  const dataSource = {
    transaction: <T>(run: (m: EntityManager) => Promise<T>) => run(manager),
  } as unknown as DataSource;
  return {
    service: new JournalEntryCommandService(dataSource),
    manager,
    entries,
    lines,
  };
}

const pending = {
  id: 'e1',
  status: 'PENDING' as const,
  entryDate: '2026-12-01',
};

describe('JournalEntryCommandService', () => {
  it('duyệt cấp số kế tiếp trong ngày', async () => {
    const { service, manager, entries } = setup(pending, 0);
    await expect(service.approve(manager, 'e1', 'u1')).resolves.toBe(
      'NKC-20261201-0008',
    );
    expect(entries.update).toHaveBeenCalledWith(
      'e1',
      expect.objectContaining({ status: 'POSTED', approvedBy: 'u1' }),
    );
  });

  it('chỉ sửa và xóa được bút toán chờ duyệt', async () => {
    const { service } = setup({ ...pending, status: 'POSTED' });
    await expect(service.update('e1', {})).rejects.toThrow(BadRequestException);
    await expect(service.softDelete('e1')).rejects.toThrow(BadRequestException);
  });

  it('sửa dòng lệch Nợ Có bị từ chối', async () => {
    const { service } = setup(pending);
    await expect(
      service.update('e1', {
        lines: [
          { accountId: 'a', debit: 10, credit: 0 },
          { accountId: 'b', debit: 0, credit: 9 },
        ],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('hạch toán tay khi đã ghi sổ thì báo trùng', async () => {
    const { service, manager } = setup({ ...pending, status: 'POSTED' });
    await expect(
      service.postManual(
        manager,
        { sourceType: 'BANK', sourceId: 's1' } as never,
        [
          { accountId: 'a', debit: 10, credit: 0, description: '' },
          { accountId: 'b', debit: 0, credit: 10, description: '' },
        ],
        'fp',
        'u1',
      ),
    ).rejects.toThrow(ConflictException);
  });
});
